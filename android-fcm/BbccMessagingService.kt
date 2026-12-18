package com.bbcc.skillhub

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class BbccMessagingService : FirebaseMessagingService() {

    companion object {
        const val CHANNEL_ID = "bbcc_high_alerts"
        const val CHANNEL_NAME = "BBCC Live Class, Notes & Chat Alerts"
        const val BACKEND_BASE = "https://balbharticoachingcenter.onrender.com"

        fun createHighPriorityChannel(ctx: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val mgr = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                if (mgr.getNotificationChannel(CHANNEL_ID) != null) return
                val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                val channel = NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Instant alerts for Live Classes, E-Library PDFs, and BHARTI Live Chat"
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 250, 120, 250)
                    setSound(soundUri, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build())
                }
                mgr.createNotificationChannel(channel)
            }
        }

        fun syncTokenToBackend(ctx: Context, token: String, jwt: String? = null) {
            Thread {
                try {
                    val prefs = ctx.getSharedPreferences("bbcc_fcm", Context.MODE_PRIVATE)
                    val oldToken = prefs.getString("token", "") ?: ""
                    val authJwt = jwt ?: prefs.getString("jwt", "") ?: ""
                    val endpoint = if (oldToken.isNotEmpty() && oldToken != token) {
                        "$BACKEND_BASE/api/fcm/refresh"
                    } else {
                        "$BACKEND_BASE/api/fcm/register"
                    }
                    val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        setRequestProperty("Content-Type", "application/json")
                        if (authJwt.isNotEmpty()) setRequestProperty("Authorization", "Bearer $authJwt")
                        doOutput = true
                        connectTimeout = 8000
                        readTimeout = 8000
                    }
                    val body = JSONObject().apply {
                        put("token", token)
                        if (oldToken.isNotEmpty() && oldToken != token) put("oldToken", oldToken)
                        put("platform", "android")
                    }.toString()
                    conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                    if (conn.responseCode in 200..299) {
                        prefs.edit().putString("token", token).apply()
                    }
                    conn.disconnect()
                } catch (_: Exception) {}
            }.start()
        }
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        syncTokenToBackend(applicationContext, token)
    }

    override fun onMessageReceived(msg: RemoteMessage) {
        super.onMessageReceived(msg)
        createHighPriorityChannel(applicationContext)

        val data = msg.data
        val title = msg.notification?.title ?: data["title"] ?: "BBCC SKILL HUB"
        val body = msg.notification?.body ?: data["body"] ?: "नया अपडेट उपलब्ध है"
        val targetUrl = data["url"] ?: "/#/dash"

        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("bbcc_target_url", targetUrl)
        }
        val pi = PendingIntent.getActivity(
            this,
            System.currentTimeMillis().toInt(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()

        val mgr = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        mgr.notify((System.currentTimeMillis() and 0x7fffffff).toInt(), notification)
    }
}
