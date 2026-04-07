package com.example

import android.os.Handler
import android.os.Looper

class ForegroundTranslateService {
    private val mainHandler = Handler(Looper.getMainLooper())

    fun showTranslationOverlay() {
        // Clear previous overlay first
        clearTranslationOverlay()
        // Then show new overlay
        // ... existing implementation ...
    }

    fun clearTranslationOverlay() {
        // Execute synchronously without handler post
        // ... existing implementation ...
    }

    fun toggleTranslationOverlay() {
        if (isTranslating) {
            showTranslationOverlay()
        } else {
            clearTranslationOverlay()
        }
    }
}