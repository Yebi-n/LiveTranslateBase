package com.livetranslatebase

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * React Native Native Module bridging the JS layer to the Android Accessibility Service.
 */
class AccessibilityModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "AccessibilityModule"

    @ReactMethod
    fun checkPermission(promise: Promise) {
        try {
            promise.resolve(isAccessibilityServiceEnabled())
        } catch (e: Exception) {
            promise.reject("CHECK_FAILED", e.message)
        }
    }

    @ReactMethod
    fun openAccessibilitySettings() {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactApplicationContext.startActivity(intent)
    }

    @ReactMethod
    fun startObserving(promise: Promise) {
        if (!isAccessibilityServiceEnabled()) {
            promise.reject("NO_PERMISSION", "Accessibility service not enabled")
            return
        }
        LiveTranslateAccessibilityService.isTranslating = true
        promise.resolve(true)
    }

    @ReactMethod
    fun stopObserving(promise: Promise) {
        LiveTranslateAccessibilityService.isTranslating = false
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("onTextNodesExtracted", null)
        promise.resolve(true)
    }

    private fun isAccessibilityServiceEnabled(): Boolean {
        val ctx = reactApplicationContext
        val targetService = "${ctx.packageName}/${ctx.packageName}.LiveTranslateAccessibilityService"

        // Primary: parse Settings.Secure string (colon-delimited)
        val enabledServices = Settings.Secure.getString(
            ctx.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
        ) ?: ""
        if (enabledServices.split(":").any { it.equals(targetService, ignoreCase = true) }) {
            return true
        }

        // Fallback: AccessibilityManager service list (catches edge-case timing gaps)
        val am = ctx.getSystemService(android.content.Context.ACCESSIBILITY_SERVICE)
                as android.view.accessibility.AccessibilityManager
        return am.getEnabledAccessibilityServiceList(
            android.accessibilityservice.AccessibilityServiceInfo.FEEDBACK_ALL_MASK
        ).any { info ->
            info.resolveInfo.serviceInfo.let { si ->
                "${si.packageName}/${si.name}".equals(targetService, ignoreCase = true)
            }
        }
    }

    // ── Overlay service (ForegroundTranslateService) ──────────────────────

    @ReactMethod
    fun checkOverlayPermission(promise: Promise) {
        promise.resolve(Settings.canDrawOverlays(reactApplicationContext))
    }

    @ReactMethod
    fun openOverlaySettings() {
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${reactApplicationContext.packageName}")
        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        reactApplicationContext.startActivity(intent)
    }

    @ReactMethod
    fun startOverlayService(promise: Promise) {
        try {
            if (!Settings.canDrawOverlays(reactApplicationContext)) {
                promise.reject("NO_OVERLAY_PERMISSION", "Display over other apps permission not granted")
                return
            }
            val intent = Intent(reactApplicationContext, ForegroundTranslateService::class.java).apply {
                action = ForegroundTranslateService.ACTION_START
            }
            reactApplicationContext.startForegroundService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("START_FAILED", e.message)
        }
    }

    @ReactMethod
    fun stopOverlayService(promise: Promise) {
        try {
            val intent = Intent(reactApplicationContext, ForegroundTranslateService::class.java).apply {
                action = ForegroundTranslateService.ACTION_STOP
            }
            reactApplicationContext.startService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
         promise.reject("STOP_FAILED", e.message)
        }
    }

    @ReactMethod
    fun showOverlay(nodes: ReadableArray, promise: Promise) {
        try {
            val list = mutableListOf<Map<String, Any>>()
            for (i in 0 until nodes.size()) {
                val node = nodes.getMap(i) ?: continue
                list.add(mapOf(
                    "x" to node.getInt("x"),
                    "y" to node.getInt("y"),
                    "width" to node.getInt("width"),
                    "height" to node.getInt("height"),
                    "translatedText" to (node.getString("translatedText") ?: "")
                ))
            }
            ForegroundTranslateService.instance?.showTranslationOverlay(list)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SHOW_OVERLAY_FAILED", e.message)
        }
    }

    @ReactMethod
    fun clearOverlay(promise: Promise) {
        ForegroundTranslateService.instance?.clearTranslationOverlay()
        promise.resolve(true)
    }

    @ReactMethod
    fun updateLanguageSettings(inputLang: String, targetLang: String) {
        reactApplicationContext
            .getSharedPreferences("lt_prefs", android.content.Context.MODE_PRIVATE)
            .edit()
            .putString("input_lang", inputLang)
            .putString("target_lang", targetLang)
            .apply()
    }


    // Required for NativeEventEmitter support on Android
    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}
}
