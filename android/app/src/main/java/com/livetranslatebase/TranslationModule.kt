package com.livetranslatebase

import com.facebook.react.bridge.*
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.Translator
import com.google.mlkit.nl.translate.TranslatorOptions
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.languageid.LanguageIdentifier
import kotlinx.coroutines.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class TranslationModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        var sharedInstance: TranslationModule? = null

        // 언어 쌍별 Translator 캐시 (재생성 비용 제거)
        private val translatorCache = mutableMapOf<String, Translator>()
        private val cacheReady = mutableSetOf<String>()      // downloadModelIfNeeded 완료된 키
        private val langIdClient: LanguageIdentifier by lazy { LanguageIdentification.getClient() }
    }

    init {
        sharedInstance = this
    }

    override fun getName(): String = "TranslationModule"

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    // ── React Native 브리지용 ────────────────────────────────────────────────

    @ReactMethod
    fun translateWithMLKit(texts: ReadableArray, targetLang: String, inputLang: String, promise: Promise) {
        val list = (0 until texts.size()).map { texts.getString(it) ?: "" }
        translateDirectly(list, targetLang, inputLang) { results ->
            val arr = WritableNativeArray()
            results.forEach { arr.pushString(it) }
            promise.resolve(arr)
        }
    }

    @ReactMethod
    fun detectLanguage(text: String, promise: Promise) {
        langIdClient.identifyLanguage(text)
            .addOnSuccessListener { lang -> promise.resolve(lang) }
            .addOnFailureListener { promise.resolve("und") }
    }

    /** 언어 쌍에 대한 Translator를 미리 준비해 캐시 (첫 번역 지연 제거) */
    fun warmUp(srcLang: String, targetLang: String) {
        scope.launch {
            val cacheKey = "$srcLang→$targetLang"
            getOrCreateTranslator(srcLang, targetLang, cacheKey) { /* warm-up only */ }
        }
    }

    // ── 네이티브 직접 호출용 (JS 컨텍스트 불필요) ───────────────────────────

    fun translateDirectly(
        texts: List<String>,
        targetLang: String,
        inputLang: String,
        callback: (List<String>) -> Unit,
    ) {
        scope.launch {
            try {
                val results = texts.toMutableList()
                if (texts.isEmpty()) { callback(results); return@launch }

                // inputLang이 지정된 경우: 언어 감지 후 필터링
                // 혼합 텍스트(영어 20%+ 포함)는 감지 언어가 ko여도 포함
                val indicesToTranslate: List<Int>
                if (inputLang == "auto" || inputLang == "und") {
                    indicesToTranslate = texts.indices.toList()
                } else {
                    val detected = Array(texts.size) { "und" }
                    val latch = CountDownLatch(texts.size)
                    texts.forEachIndexed { i, text ->
                        langIdClient.identifyLanguage(text)
                            .addOnSuccessListener { lang -> detected[i] = lang; latch.countDown() }
                            .addOnFailureListener { latch.countDown() }
                    }
                    latch.await(3, TimeUnit.SECONDS)
                    indicesToTranslate = texts.indices.filter { i ->
                        val d = detected[i]
                        if (d == "und" || d.startsWith(inputLang)) return@filter true
                        // 감지 언어가 불일치해도 라틴 비율 20% 이상이면 포함 (혼합 텍스트)
                        val latinRatio = texts[i].count { c -> c in 'A'..'Z' || c in 'a'..'z' }
                            .toFloat() / texts[i].length.toFloat()
                        latinRatio >= 0.2f
                    }
                }

                if (indicesToTranslate.isEmpty()) { callback(results); return@launch }

                // 혼합 텍스트 처리: 한글이 섞인 경우 영문 부분만 추출하여 번역 후 재조합
                val jobs = indicesToTranslate.map { origIdx ->
                    val job = buildMixedTextJob(texts[origIdx])
                    Triple(origIdx, job.first, job.second)   // (origIdx, toTranslate, reconstruct)
                }.filter { (_, toTranslate, _) -> toTranslate.isNotBlank() }

                if (jobs.isEmpty()) { callback(results); return@launch }

                val srcLang = if (inputLang == "auto" || inputLang == "und")
                    TranslateLanguage.ENGLISH else bcp47ToMLKit(inputLang)
                val tgtLang  = bcp47ToMLKit(targetLang)
                val cacheKey = "$srcLang→$tgtLang"

                getOrCreateTranslator(srcLang, tgtLang, cacheKey) { translator ->
                    val translated = MutableList(jobs.size) { "" }
                    var pending  = jobs.size
                    var hasError = false

                    jobs.forEachIndexed { tIdx, (_, toTranslate, _) ->
                        translator.translate(toTranslate)
                            .addOnSuccessListener { tr ->
                                translated[tIdx] = tr
                                pending--
                                if (pending == 0 && !hasError) {
                                    jobs.forEachIndexed { tIdx2, (origIdx, _, reconstruct) ->
                                        results[origIdx] = reconstruct(translated[tIdx2])
                                    }
                                    callback(results)
                                }
                            }
                            .addOnFailureListener {
                                if (!hasError) { hasError = true; callback(results) }
                            }
                    }
                }
            } catch (e: Exception) {
                callback(texts.toMutableList())
            }
        }
    }

    /**
     * 혼합 텍스트(한글+영어) 처리:
     * - 순수 영어 → (원문, 그대로 반환)
     * - 한글 포함 → 영문 단어만 추출해 번역, 한글은 원위치 유지
     * 반환: Pair(번역할 텍스트, 번역 결과를 원문에 재조합하는 함수)
     */
    private fun buildMixedTextJob(text: String): Pair<String, (String) -> String> {
        val hasKorean = text.any { it in '\uAC00'..'\uD7A3' }
        if (!hasKorean) return text to { tr -> tr }

        // 공백 단위로 분리하여 영문 단어 위치 추적
        val tokens = text.split(" ")
        val foreignIndices = tokens.indices.filter { i ->
            tokens[i].any { c -> c in 'A'..'Z' || c in 'a'..'z' }
        }
        if (foreignIndices.isEmpty()) return "" to { text }  // 번역할 영문 없음

        val foreignText = foreignIndices.joinToString(" ") { tokens[it] }

        val reconstruct: (String) -> String = { translated ->
            val trTokens = translated.split(" ")
            val result   = tokens.toMutableList()
            foreignIndices.forEachIndexed { idx, origIdx ->
                result[origIdx] = trTokens.getOrElse(idx) { tokens[origIdx] }
            }
            result.joinToString(" ")
        }
        return foreignText to reconstruct
    }

    /**
     * 캐시에서 Translator를 가져오거나 신규 생성.
     * 모델이 아직 준비 안 됐으면 downloadModelIfNeeded 후 onReady 호출.
     * 이미 준비된 경우 즉시 onReady 호출 (지연 없음).
     */
    private fun getOrCreateTranslator(
        srcLang: String,
        tgtLang: String,
        cacheKey: String,
        onReady: (Translator) -> Unit,
    ) {
        val translator = synchronized(translatorCache) {
            translatorCache.getOrPut(cacheKey) {
                Translation.getClient(
                    TranslatorOptions.Builder()
                        .setSourceLanguage(srcLang)
                        .setTargetLanguage(tgtLang)
                        .build()
                )
            }
        }

        if (cacheKey in cacheReady) {
            // 모델 이미 준비됨 → 즉시 실행
            onReady(translator)
        } else {
            translator.downloadModelIfNeeded()
                .addOnSuccessListener {
                    synchronized(cacheReady) { cacheReady.add(cacheKey) }
                    onReady(translator)
                }
                .addOnFailureListener { onReady(translator) } // 실패해도 시도
        }
    }

    private fun bcp47ToMLKit(tag: String): String = when (tag.lowercase()) {
        "zh", "zh-cn", "zh-tw", "zh-hant" -> TranslateLanguage.CHINESE
        "pt-br", "pt" -> TranslateLanguage.PORTUGUESE
        else -> tag.lowercase().take(2)
    }

    override fun onCatalystInstanceDestroy() {
        scope.cancel()
        if (sharedInstance === this) sharedInstance = null
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}
}
