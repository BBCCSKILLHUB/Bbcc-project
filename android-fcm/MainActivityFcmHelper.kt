package com.bbcc.skillhub

import android.Manifest
import android.app.AlertDialog
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessaging

object MainActivityFcmHelper {

    fun initNotifications(activity: ComponentActivity, onTargetUrl: (String) -> Unit) {
        BbccMessagingService.createHighPriorityChannel(activity.applicationContext)

        activity.intent?.getStringExtra("bbcc_target_url")?.let { url ->
            if (url.isNotEmpty()) onTargetUrl(url)
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val perm = Manifest.permission.POST_NOTIFICATIONS
            when {
                ContextCompat.checkSelfPermission(activity, perm) == PackageManager.PERMISSION_GRANTED -> {
                    fetchAndSyncFcmToken(activity)
                }
                activity.shouldShowRequestPermissionRationale(perm) -> {
                    showPermissionExplanationDialog(activity) {
                        requestPermLauncher(activity).launch(perm)
                    }
                }
                else -> {
                    showPermissionExplanationDialog(activity) {
                        requestPermLauncher(activity).launch(perm)
                    }
                }
            }
        } else {
            fetchAndSyncFcmToken(activity)
        }
    }

    private fun requestPermLauncher(activity: ComponentActivity) =
        activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) fetchAndSyncFcmToken(activity)
        }

    private fun showPermissionExplanationDialog(activity: ComponentActivity, onProceed: () -> Unit) {
        AlertDialog.Builder(activity)
            .setTitle("🔔 तुरंत Notifications चालू करें")
            .setMessage("Live Class 🔴, नए Study Notes 📚 और Live Chat 💬 का अलर्ट ऐप बंद रहने पर भी तुरंत पाने के लिए Notification अनुमति दें (बैटरी-फ्रेंडली, बिना बैकग्राउंड लूप)।")
            .setPositiveButton("Allow करें") { _, _ -> onProceed() }
            .setNegativeButton("बाद में", null)
            .show()
    }

    fun fetchAndSyncFcmToken(activity: ComponentActivity, jwt: String? = null) {
        FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
            if (!token.isNullOrEmpty()) {
                BbccMessagingService.syncTokenToBackend(activity.applicationContext, token, jwt)
            }
        }
    }
}
