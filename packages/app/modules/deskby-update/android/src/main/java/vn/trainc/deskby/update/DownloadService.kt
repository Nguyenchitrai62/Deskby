package vn.trainc.deskby.update

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** Chỉ để Android không ngủ đông app trong lúc tải; việc tải vẫn do phần JS làm qua kết nối đang có. */
class DownloadService : Service() {
  private var lock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val percent = intent?.getIntExtra(PERCENT, 0) ?: 0
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC else 0
    ServiceCompat.startForeground(this, RUNNING_ID, running(this, percent), type)
    if (lock == null) {
      lock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "deskby:tai-ban-moi")
        .apply { acquire(LOCK_MS) }
    }
    active = true
    return START_NOT_STICKY
  }

  /** Android 15 giới hạn tổng giờ của loại dịch vụ này; hết giờ thì phải tự dừng. */
  override fun onTimeout(startId: Int, fgsType: Int) = stopSelf()

  override fun onDestroy() {
    active = false
    lock?.takeIf { it.isHeld }?.release()
    lock = null
    super.onDestroy()
  }

  companion object {
    private const val CHANNEL = "deskby-cap-nhat"
    private const val PERCENT = "percent"
    private const val RUNNING_ID = 7301
    private const val READY_ID = 7302
    private const val LOCK_MS = 30 * 60 * 1000L

    @Volatile private var active = false

    private fun text(context: Context, vi: String, en: String) =
      if (context.resources.configuration.locales[0].language == "vi") vi else en

    private fun manager(context: Context) = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun builder(context: Context): NotificationCompat.Builder {
      manager(context).createNotificationChannel(
        NotificationChannel(CHANNEL, text(context, "Cập nhật Deskby", "Deskby updates"), NotificationManager.IMPORTANCE_LOW),
      )
      return NotificationCompat.Builder(context, CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download)
    }

    private fun openApp(context: Context): PendingIntent? =
      context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
      }

    private fun running(context: Context, percent: Int): Notification =
      builder(context).setContentTitle(text(context, "Đang tải bản Deskby mới", "Downloading Deskby update")).setContentText("$percent%")
        .setProgress(100, percent, false).setOngoing(true).setOnlyAlertOnce(true)
        .setContentIntent(openApp(context)).build()

    /** Lần đầu thì mở dịch vụ (phải gọi lúc app đang hiện), sau đó chỉ cập nhật con số. */
    fun show(context: Context, percent: Int) {
      if (active) {
        manager(context).notify(RUNNING_ID, running(context, percent))
      } else {
        ContextCompat.startForegroundService(context, Intent(context, DownloadService::class.java).putExtra(PERCENT, percent))
      }
    }

    fun finish(context: Context, install: Intent?) {
      context.stopService(Intent(context, DownloadService::class.java))
      if (install == null) return
      val open = PendingIntent.getActivity(context, 1, install, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      manager(context).notify(
        READY_ID,
        builder(context).setSmallIcon(android.R.drawable.stat_sys_download_done)
          .setContentTitle(text(context, "Đã tải xong bản Deskby mới", "Deskby update downloaded"))
          .setContentText(text(context, "Chạm để cài", "Tap to install")).setAutoCancel(true).setContentIntent(open).build(),
      )
    }
  }
}
