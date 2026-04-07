package com.example

object TranslationModule {
    fun translateWith(input: String, inputLang: String, outputLang: String): String {
        // When languages don't match, return original text instead of empty
        if (inputLang != outputLang) {
            return input // Return original text instead of ""
        }
        // ... existing translation logic ...
    }

    fun processTranslationResults(results: MutableList<String>, originalTexts: List<String>) {
        for ((index, text) in results.withIndex()) {
            if (inputLang != outputLang) {
                results[index] = originalTexts[index] // Maintain original text for mismatched languages
            }
        }
    }
}