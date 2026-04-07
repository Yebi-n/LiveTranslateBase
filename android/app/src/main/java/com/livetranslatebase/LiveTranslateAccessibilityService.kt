package com.livetranslatebase

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule

class LiveTranslateAccessibilityService : AccessibilityService() {

    private val debounceHandler = Handler(Looper.getMainLooper())
    private var debounceRunnable: Runnable? = null
    private val textNodeCache = mutableMapOf<String, String>()
    private lateinit var securityModule: SecurityModule
    private var isExtracting = false

    companion object {
        var instance: LiveTranslateAccessibilityService? = null
        var isTranslating: Boolean = false
    }

    override fun onServiceConnected() {
        instance = this
        securityModule = SecurityModule(this)

        serviceInfo = AccessibilityServiceInfo().apply {
            eventTypes =
                AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED or
                AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED or
                AccessibilityEvent.TYPE_VIEW_SCROLLED
            feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC
            flags =
                AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS or
                AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS
            notificationTimeout = 500
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (!isTranslating) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg == packageName) return

        if (securityModule.isRestrictedPackage(pkg)) {
            emitSecurityStatus("paused", "Sensitive app: $pkg")
            clearOverlay()
            return
        }

        when (event.eventType) {
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED -> {
                // 페이지 전환: 캐시와 오버레이 전체 초기화
                textNodeCache.clear()
                ForegroundTranslateService.instance?.clearAll()
                emitSecurityStatus("on", null)
            }
            AccessibilityEvent.TYPE_VIEW_SCROLLED -> {
                // 스크롤: 오버레이·캐시 유지 — debounce 후 위치 업데이트만
            }
            // TYPE_WINDOW_CONTENT_CHANGED: 별도 처리 없음, 아래 debounce 공통 처리
        }

        debounceRunnable?.let { debounceHandler.removeCallbacks(it) }
        debounceRunnable = Runnable { extractAndEmit(event.source) }
        debounceHandler.postDelayed(debounceRunnable!!, 500)
    }

    private fun extractAndEmit(rootNode: AccessibilityNodeInfo?) {
        if (isExtracting) return
        isExtracting = true
        try {
            rootNode ?: return

            val textNodes = mutableListOf<TextNodeData>()
            traverseNodeTree(rootNode, textNodes)
            if (textNodes.isEmpty()) return

            // 네이티브 파이프라인: 현재 화면의 전체 노드를 전달
            // translateAndShow 내부에서 번역 캐시를 관리하므로 신규 노드만 실제 번역됨
            val nodeList = textNodes.map { node ->
                mapOf<String, Any>(
                    "originalText" to node.text,
                    "viewId"       to node.viewId,
                    "x"            to node.bounds.left,
                    "y"            to node.bounds.top,
                    "width"        to node.bounds.width(),
                    "height"       to node.bounds.height(),
                )
            }
            ForegroundTranslateService.instance?.translateAndShow(nodeList)

            // JS emit: 변경된 노드만 (in-app TranslationOverlay 컴포넌트용)
            val changedNodes = textNodes.filter { textNodeCache[it.viewId] != it.text }
            if (changedNodes.isEmpty()) return
            changedNodes.forEach { textNodeCache[it.viewId] = it.text }

            val nodesArray: WritableArray = Arguments.createArray()
            textNodes.forEach { node ->
                val boundsMap = Arguments.createMap().apply {
                    putInt("x", node.bounds.left)
                    putInt("y", node.bounds.top)
                    putInt("width", node.bounds.width())
                    putInt("height", node.bounds.height())
                }
                val map: WritableMap = Arguments.createMap().apply {
                    putString("id", node.viewId)
                    putString("originalText", node.text)
                    putString("translatedText", node.text)
                    putBoolean("isPasswordField", node.isPassword)
                    putMap("bounds", boundsMap)
                    putDouble("textSize", node.textSize.toDouble())
                }
                nodesArray.pushMap(map)
            }
            emitEvent("onTextNodesExtracted", nodesArray)
        } finally {
            isExtracting = false
        }
    }

    private fun traverseNodeTree(
        node: AccessibilityNodeInfo,
        result: MutableList<TextNodeData>,
        depth: Int = 0,
    ) {
        if (depth > 25) return

        // contentDescription은 사용하지 않음 — text만 사용
        val text = node.text?.toString()?.trim()
        if (text.isNullOrEmpty()) {
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { child ->
                    traverseNodeTree(child, result, depth + 1)
                    child.recycle()
                }
            }
            return
        }

        // text가 contentDescription과 동일하면 이미지 접근성 레이블 → 스킵
        val contentDesc = node.contentDescription?.toString()?.trim()
        if (!contentDesc.isNullOrEmpty() && text == contentDesc) {
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { child ->
                    traverseNodeTree(child, result, depth + 1)
                    child.recycle()
                }
            }
            return
        }

        // ImageView / ImageButton 클래스 노드는 텍스트가 있어도 스킵
        val className = node.className?.toString() ?: ""
        if (className == "android.widget.ImageView" || className == "android.widget.ImageButton") {
            for (i in 0 until node.childCount) {
                node.getChild(i)?.let { child ->
                    traverseNodeTree(child, result, depth + 1)
                    child.recycle()
                }
            }
            return
        }

        val bounds = Rect()
        node.getBoundsInScreen(bounds)

        val screenW = resources.displayMetrics.widthPixels
        val screenH = resources.displayMetrics.heightPixels
        val screenRect = Rect(0, 0, screenW, screenH)

        val numbersOnly = Regex("^[\\d\\s:./,+\\-()%°]+$")
        val hasAnyLetter = text.any { it.isLetter() }
        val hasLatin     = text.any { it in 'A'..'Z' || it in 'a'..'z' }
        val hasCJK       = text.any { it in '\u3040'..'\u30FF' || it in '\u4E00'..'\u9FFF' }
        val isKoreanOnly = !hasLatin && !hasCJK  // 한글만 있으면 번역 불필요

        if (text.length > 1
            && !numbersOnly.matches(text)
            && hasAnyLetter
            && !isKoreanOnly
            && node.isVisibleToUser
            && bounds.width() > 0
            && bounds.height() > 0
            && Rect.intersects(bounds, screenRect)
        ) {
            val isPassword = securityModule.isPasswordField(node)
            result.add(
                TextNodeData(
                    // 안정적 키: viewIdResourceName 우선, 없으면 텍스트 기반 (스크롤 후 같은 요소를 동일하게 인식)
                    viewId = node.viewIdResourceName ?: "t:${text.take(60)}",
                    text   = if (isPassword) "" else text,
                    bounds = bounds,
                    textSize = (bounds.height() * 0.7f).coerceIn(10f, 48f),
                    isPassword = isPassword,
                )
            )
        }

        for (i in 0 until node.childCount) {
            node.getChild(i)?.let { child ->
                traverseNodeTree(child, result, depth + 1)
                child.recycle()
            }
        }
    }

    private fun clearOverlay() {
        emitEvent("onTextNodesExtracted", Arguments.createArray())
        ForegroundTranslateService.instance?.clearAll()
    }

    private fun emitSecurityStatus(status: String, reason: String?) {
        val isPaused = status == "paused"
        ForegroundTranslateService.instance?.onSecurityPaused(isPaused)
        val map = Arguments.createMap().apply {
            putString("status", status)
            reason?.let { putString("reason", it) }
        }
        emitEvent("onSecurityStatusChanged", map)
    }

    private fun emitEvent(name: String, data: Any) {
        (application as? ReactApplication)?.reactHost
            ?.currentReactContext
            ?.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            ?.emit(name, data)
    }

    override fun onInterrupt() {
        clearOverlay()
        textNodeCache.clear()
        debounceRunnable?.let { debounceHandler.removeCallbacks(it) }
    }

    override fun onDestroy() {
        super.onDestroy()
        instance = null
    }
}

data class TextNodeData(
    val viewId: String,
    val text: String,
    val bounds: Rect,
    val textSize: Float,
    val isPassword: Boolean,
)
