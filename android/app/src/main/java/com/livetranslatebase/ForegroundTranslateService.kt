package com.livetranslatebase

import android.app.*
import android.content.Context
import android.content.Intent
import android.graphics.*
import android.graphics.drawable.GradientDrawable
import android.os.*
import android.provider.Settings
import android.view.*
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import com.facebook.react.ReactApplication
import com.facebook.react.modules.core.DeviceEventManagerModule

class ForegroundTranslateService : Service() {

    companion object {
        const val ACTION_START = "com.livetranslatebase.START_OVERLAY"
        const val ACTION_STOP  = "com.livetranslatebase.STOP_OVERLAY"
        private const val NOTIF_ID   = 1001
        private const val CHANNEL_ID = "livetranslate_fg"
        var instance: ForegroundTranslateService? = null
    }

    private var windowManager: WindowManager? = null
    private var overlayRoot: FrameLayout? = null
    private var bgCircle: View? = null
    private var iconLabel: TextView? = null
    private lateinit var overlayParams: WindowManager.LayoutParams

    private val mainHandler = Handler(Looper.getMainLooper())

    // ── 오버레이 맵 ────────────────────────────────────────────────────────
    // key = "originalText_occurrenceIndex"  →  (TextView, LayoutParams)
    // 스크롤 시 기존 뷰를 재활용하여 깜빡임 없이 위치만 업데이트
    private data class OverlayEntry(
        val view: TextView,
        val params: WindowManager.LayoutParams,
        var translatedText: String,
    )
    private val overlayMap = LinkedHashMap<String, OverlayEntry>()

    // originalText → translatedText 번역 캐시
    // 같은 텍스트는 재번역 없이 즉시 오버레이
    private val translationCache = mutableMapOf<String, String>()

    private var lastNodes: List<Map<String, Any>> = emptyList()

    private var downRawX = 0f
    private var downRawY = 0f
    private var initX = 0
    private var initY = 0
    private var longPressRunnable: Runnable? = null
    private val LONG_PRESS_MS = 500L

    // ── Lifecycle ──────────────────────────────────────────────────────────

    override fun onBind(intent: Intent?) = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                if (!Settings.canDrawOverlays(this)) {
                    emitToRN("onOverlayError", "Overlay permission not granted")
                    stopSelf()
                    return START_NOT_STICKY
                }
                startForeground(NOTIF_ID, buildNotification("Tap ▶ to start translation"))
                addOverlay()
                if (lastNodes.isNotEmpty() && LiveTranslateAccessibilityService.isTranslating) {
                    showTranslationOverlay(lastNodes)
                }
                // Translator 미리 로드 (첫 번역 지연 제거)
                val prefs = getSharedPreferences("lt_prefs", Context.MODE_PRIVATE)
                val tgt = prefs.getString("target_lang", "ko") ?: "ko"
                val inp = prefs.getString("input_lang", "en").let { if (it == "auto") "en" else it ?: "en" }
                TranslationModule.sharedInstance?.warmUp(inp, tgt)
            }
            ACTION_STOP -> {
                removeOverlay()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        super.onDestroy()
        removeOverlay()
        LiveTranslateAccessibilityService.isTranslating = false
        instance = null
    }

    // ── 플로팅 버튼 ────────────────────────────────────────────────────────

    private fun addOverlay() {
        if (overlayRoot != null) return
        val sizePx = dp(56)

        overlayParams = WindowManager.LayoutParams(
            sizePx, sizePx,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.END
            x = dp(12)
            y = dp(100)
        }

        overlayRoot = FrameLayout(this)

        bgCircle = View(this).apply {
            layoutParams = FrameLayout.LayoutParams(sizePx, sizePx)
            background = circleDrawable(Color.WHITE)
            elevation = dp(6).toFloat()
        }
        overlayRoot!!.addView(bgCircle)

        iconLabel = TextView(this).apply {
            layoutParams = FrameLayout.LayoutParams(sizePx, sizePx)
            gravity = Gravity.CENTER
            text = "\u25B6"
            textSize = 20f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#374151"))
        }
        overlayRoot!!.addView(iconLabel)

        overlayRoot!!.setOnTouchListener(touchListener())
        windowManager!!.addView(overlayRoot, overlayParams)
    }

    private fun removeOverlay() {
        mainHandler.post { clearOverlayMapInternal() }
        longPressRunnable?.let { mainHandler.removeCallbacks(it) }
        overlayRoot?.let {
            try { windowManager?.removeView(it) } catch (_: Exception) {}
            overlayRoot = null
            bgCircle = null
            iconLabel = null
        }
    }

    // ── 터치 ──────────────────────────────────────────────────────────────

    private fun touchListener() = View.OnTouchListener { view, event ->
        when (event.action) {
            MotionEvent.ACTION_DOWN -> {
                downRawX = event.rawX
                downRawY = event.rawY
                initX = overlayParams.x
                initY = overlayParams.y
                longPressRunnable = Runnable {
                    view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                    val intent = Intent(this, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    }
                    startActivity(intent)
                }
                mainHandler.postDelayed(longPressRunnable!!, LONG_PRESS_MS)
            }
            MotionEvent.ACTION_MOVE -> {
                val dx = (event.rawX - downRawX).toInt()
                val dy = (event.rawY - downRawY).toInt()
                if (Math.abs(dx) > dp(8) || Math.abs(dy) > dp(8)) {
                    longPressRunnable?.let { mainHandler.removeCallbacks(it) }
                    longPressRunnable = null
                }
                overlayParams.x = initX + dx
                overlayParams.y = initY + dy
                try { windowManager?.updateViewLayout(overlayRoot, overlayParams) } catch (_: Exception) {}
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                val movedX = Math.abs(event.rawX - downRawX)
                val movedY = Math.abs(event.rawY - downRawY)
                longPressRunnable?.let { mainHandler.removeCallbacks(it) }
                longPressRunnable = null
                if (event.action == MotionEvent.ACTION_UP && movedX < dp(8) && movedY < dp(8)) {
                    toggleTranslation()
                }
            }
        }
        true
    }

    // ── 번역 토글 ─────────────────────────────────────────────────────────

    private fun toggleTranslation() {
        val next = !LiveTranslateAccessibilityService.isTranslating
        LiveTranslateAccessibilityService.isTranslating = next
        if (!next) mainHandler.post { clearAll() }
        refreshButtonUI(if (next) State.ON else State.OFF)
        emitToRN("onTranslateStatusChanged", if (next) "on" else "off")
        updateNotificationText(
            if (next) "Translating — tap ⏸ to pause"
            else "Paused — tap ▶ to start"
        )
    }

    fun onSecurityPaused(paused: Boolean) {
        mainHandler.post {
            if (paused) {
                refreshButtonUI(State.PAUSED)
                clearOverlayMapInternal()
                Toast.makeText(this, "Translation paused on secure screen", Toast.LENGTH_SHORT).show()
            } else {
                val state = if (LiveTranslateAccessibilityService.isTranslating) State.ON else State.OFF
                refreshButtonUI(state)
            }
        }
    }

    // ── 네이티브 번역 파이프라인 ───────────────────────────────────────────

    fun translateAndShow(nodes: List<Map<String, Any>>) {
        if (!LiveTranslateAccessibilityService.isTranslating) return
        lastNodes = nodes

        val prefs      = getSharedPreferences("lt_prefs", Context.MODE_PRIVATE)
        val targetLang = prefs.getString("target_lang", "ko") ?: "ko"
        val rawInput   = prefs.getString("input_lang", "en") ?: "en"
        val inputLang  = if (rawInput == "auto") "en" else rawInput

        // 번역 캐시에 이미 있는 노드와 없는 노드 분리
        val cached   = nodes.filter { translationCache.containsKey(it["originalText"] as? String) }
        val uncached = nodes.filter { !translationCache.containsKey(it["originalText"] as? String) }

        // 캐시된 노드는 즉시 오버레이 업데이트 (위치 이동 포함)
        if (cached.isNotEmpty()) {
            val readyNodes = cached.map { n ->
                val orig = n["originalText"] as? String ?: ""
                n.toMutableMap().apply { put("translatedText", translationCache[orig] ?: orig) }
            }
            showTranslationOverlay(readyNodes, removeAbsent = uncached.isEmpty())
        }

        if (uncached.isEmpty()) return

        val texts = uncached.map { it["originalText"] as? String ?: "" }
        TranslationModule.sharedInstance?.translateDirectly(texts, targetLang, inputLang) { results ->
            texts.forEachIndexed { i, orig ->
                translationCache[orig] = results.getOrElse(i) { orig }
            }
            // 신규 번역 완료 후 전체 노드를 다시 한 번 오버레이 (위치 포함)
            val allReady = nodes.map { n ->
                val orig = n["originalText"] as? String ?: ""
                n.toMutableMap().apply { put("translatedText", translationCache[orig] ?: orig) }
            }
            showTranslationOverlay(allReady, removeAbsent = true)
        }
    }

    // ── 번역 오버레이 (증분 업데이트) ─────────────────────────────────────

    /**
     * nodes: 현재 화면에 표시할 노드 목록 (translatedText 포함)
     * removeAbsent: true면 목록에 없는 기존 오버레이 제거 (스크롤 아웃된 노드)
     */
    fun showTranslationOverlay(nodes: List<Map<String, Any>>, removeAbsent: Boolean = true) {
        if (!LiveTranslateAccessibilityService.isTranslating) return
        mainHandler.post {
            val screenW = resources.displayMetrics.widthPixels
            val screenH = resources.displayMetrics.heightPixels

            // 동일 originalText 중복 처리용 카운터
            val occurrenceCount = mutableMapOf<String, Int>()
            val incomingKeys    = mutableSetOf<String>()

            nodes.forEach { node ->
                val origText   = (node["originalText"]  as? String) ?: return@forEach
                val translated = (node["translatedText"] as? String) ?: return@forEach
                val x = (node["x"]     as? Int) ?: return@forEach
                val y = (node["y"]     as? Int) ?: return@forEach
                val w = (node["width"] as? Int) ?: return@forEach
                if (translated.isBlank() || w <= 0 || y > screenH) return@forEach

                val idx = occurrenceCount.getOrDefault(origText, 0)
                occurrenceCount[origText] = idx + 1
                val key = "${origText}_$idx"
                incomingKeys.add(key)

                val clampedX = x.coerceIn(0, (screenW - w).coerceAtLeast(0))
                val clampedY = y.coerceIn(0, screenH)

                val existing = overlayMap[key]
                if (existing != null) {
                    // 이미 있는 뷰: 위치 업데이트 + 텍스트 갱신
                    existing.params.x     = clampedX
                    existing.params.y     = clampedY
                    existing.params.width = w.coerceAtMost(screenW)
                    if (existing.translatedText != translated) {
                        existing.view.text    = translated
                        existing.translatedText = translated
                    }
                    try { windowManager?.updateViewLayout(existing.view, existing.params) } catch (_: Exception) {}
                } else {
                    // 신규 뷰 생성
                    val tv = TextView(this).apply {
                        text      = translated
                        textSize  = 12f
                        setTextColor(Color.WHITE)
                        setPadding(dp(4), dp(2), dp(4), dp(2))
                        background = GradientDrawable().apply {
                            setColor(Color.argb(165, 0, 0, 0))
                            cornerRadius = dp(4).toFloat()
                        }
                        maxLines  = 3
                        ellipsize = android.text.TextUtils.TruncateAt.END
                    }
                    val params = WindowManager.LayoutParams(
                        w.coerceAtMost(screenW),
                        WindowManager.LayoutParams.WRAP_CONTENT,
                        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                        WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                        PixelFormat.TRANSLUCENT
                    ).apply {
                        gravity  = Gravity.TOP or Gravity.START
                        this.x   = clampedX
                        this.y   = clampedY
                    }
                    try {
                        windowManager?.addView(tv, params)
                        overlayMap[key] = OverlayEntry(tv, params, translated)
                    } catch (_: Exception) {}
                }
            }

            // 화면에서 사라진 노드 제거 (스크롤 아웃)
            if (removeAbsent) {
                val toRemove = overlayMap.keys.filter { it !in incomingKeys }
                toRemove.forEach { key ->
                    try { windowManager?.removeView(overlayMap[key]!!.view) } catch (_: Exception) {}
                    overlayMap.remove(key)
                }
            }
        }
    }

    /** 오버레이 뷰만 제거 (translationCache 유지 — 보안 일시정지 등) */
    fun clearTranslationOverlay() {
        mainHandler.post { clearOverlayMapInternal() }
    }

    /** 오버레이 + 번역 캐시 전체 초기화 (페이지 전환, 번역 끄기) */
    fun clearAll() {
        clearOverlayMapInternal()
        translationCache.clear()
        lastNodes = emptyList()
    }

    private fun clearOverlayMapInternal() {
        overlayMap.forEach { (_, entry) ->
            try { windowManager?.removeView(entry.view) } catch (_: Exception) {}
        }
        overlayMap.clear()
    }

    // ── UI 상태 ───────────────────────────────────────────────────────────

    private enum class State { OFF, ON, PAUSED }

    private fun refreshButtonUI(state: State) {
        mainHandler.post {
            when (state) {
                State.OFF -> {
                    bgCircle?.background = circleDrawable(Color.WHITE, Color.argb(30, 0, 0, 0))
                    iconLabel?.text = "\u25B6"
                    iconLabel?.textSize = 20f
                    iconLabel?.setTextColor(Color.parseColor("#374151"))
                }
                State.ON -> {
                    bgCircle?.background = circleDrawable(Color.parseColor("#2563EB"), Color.argb(60, 37, 99, 235))
                    iconLabel?.text = "\u23F8"
                    iconLabel?.textSize = 18f
                    iconLabel?.setTextColor(Color.WHITE)
                }
                State.PAUSED -> {
                    bgCircle?.background = circleDrawable(Color.parseColor("#DC2626"), Color.argb(60, 220, 38, 38))
                    iconLabel?.text = "\u26A0"
                    iconLabel?.textSize = 20f
                    iconLabel?.setTextColor(Color.WHITE)
                }
            }
        }
    }

    private fun circleDrawable(fillColor: Int, shadowColor: Int = Color.argb(40, 0, 0, 0)): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(fillColor)
            setStroke(2, shadowColor)
        }
    }

    // ── 알림 ──────────────────────────────────────────────────────────────

    private fun buildNotification(text: String): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "LiveTranslate", NotificationManager.IMPORTANCE_LOW)
                    .apply { description = "Translation overlay active"; setShowBadge(false) }
            )
        }
        val stopPi = PendingIntent.getService(
            this, 0,
            Intent(this, ForegroundTranslateService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val openPi = PendingIntent.getActivity(
            this, 1,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("LiveTranslate")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_compass)
            .setContentIntent(openPi)
            .setOngoing(true)
            .setSilent(true)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopPi)
            .build()
    }

    private fun updateNotificationText(text: String) {
        getSystemService(NotificationManager::class.java).notify(NOTIF_ID, buildNotification(text))
    }

    // ── RN 이벤트 ─────────────────────────────────────────────────────────

    private fun emitToRN(name: String, data: Any) {
        (application as? ReactApplication)?.reactHost
            ?.currentReactContext
            ?.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            ?.emit(name, data)
    }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()
}
