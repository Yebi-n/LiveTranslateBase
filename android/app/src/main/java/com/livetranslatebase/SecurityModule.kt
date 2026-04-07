package com.livetranslatebase

import android.content.Context
import android.text.InputType
import android.view.accessibility.AccessibilityNodeInfo

class SecurityModule(private val context: Context) {

    companion object {
        private val RESTRICTED_PACKAGES = setOf(
            // Korean banking
            "com.kakaobank.channel",
            "com.kbstar.kbbank",
            "com.shinhan.sbanking",
            "com.wooribank.smart.pbplus",
            "com.nh.cashcow",
            "kr.co.citibank.smartbankingkorean",
            "com.ibk.spbs",
            "com.hanabank.ebk.channel.android.hananbank",
            // Samsung / Google Pay
            "com.samsung.android.spay",
            "com.google.android.apps.walletnfcrel",
            // System authentication
            "com.google.android.gms",
            "com.android.keyguard",
            "com.android.settings.password",
            // Global banking
            "com.chase.sig.android",
            "com.bofa.acc.ahapp",
            "com.usaa.mobile.android.usaa",
            "com.barclays.android.barclaysmobilebanking",
            "com.wellsfargo.mobile.app",
            // Crypto wallets
            "io.metamask",
            "com.coinbase.android",
        )
    }

    fun isRestrictedPackage(packageName: String): Boolean {
        return packageName in RESTRICTED_PACKAGES
    }

    fun isPasswordField(node: AccessibilityNodeInfo): Boolean {
        if (node.isPassword) return true
        val inputType = node.inputType
        return (inputType and InputType.TYPE_TEXT_VARIATION_PASSWORD) != 0 ||
               (inputType and InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) != 0 ||
               (inputType and InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD) != 0 ||
               (inputType and InputType.TYPE_NUMBER_VARIATION_PASSWORD) != 0
    }
}
