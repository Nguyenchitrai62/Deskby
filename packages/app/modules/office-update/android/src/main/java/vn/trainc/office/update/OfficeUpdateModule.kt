package vn.trainc.office.update

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Uri
import android.provider.MediaStore
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import kotlinx.coroutines.delay

/**
 * Giữ file cài bản mới trên máy: tải dở thì lần sau tải tiếp, tải xong thì chỉ việc cài. Android chỉ cho
 * cài đè khi file có cùng chữ ký với app đang chạy, và luôn hỏi người dùng.
 */
class OfficeUpdateModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private var build = 0

  private fun fileOf(build: Int) = File(File(context.filesDir, "ban-moi").apply { mkdirs() }, "office-$build.apk")

  private fun installIntent(): Intent {
    val uri = FileProvider.getUriForFile(context, "${context.packageName}.FileSystemFileProvider", fileOf(build))
    return Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
  }

  override fun definition() = ModuleDefinition {
    Name("OfficeUpdate")

    /** Chọn bản cần tải, bỏ file của các bản khác. Trả về số byte đã có sẵn. */
    AsyncFunction("prepare") { next: Int ->
      build = next
      val file = fileOf(next)
      file.parentFile?.listFiles()?.filter { it != file }?.forEach { it.delete() }
      File(context.cacheDir, "office-update.apk").delete()
      file.length().toDouble()
    }
    AsyncFunction("append") { data: String ->
      val file = fileOf(build)
      FileOutputStream(file, true).use { it.write(Base64.decode(data, Base64.DEFAULT)) }
      file.length().toDouble()
    }
    AsyncFunction("discard") { fileOf(build).delete(); Unit }

    /** Đang dùng mạng tính tiền theo dung lượng, như 4G. */
    AsyncFunction("metered") {
      (context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).isActiveNetworkMetered
    }

    /** Giữ app chạy khi chuyển sang app khác hoặc tắt màn hình, kèm thông báo tiến độ. */
    AsyncFunction("progress") { percent: Int -> DownloadService.show(context, percent) }
    AsyncFunction("finish") { ready: Boolean -> DownloadService.finish(context, if (ready) installIntent() else null) }

    /** Bộ đếm giờ của JS ngừng khi app ở nền nên phải chờ bằng cái này. */
    AsyncFunction("pause") Coroutine { ms: Double -> delay(ms.toLong()) }

    AsyncFunction("install") { context.startActivity(installIntent()) }

    /** Chuyển file app vừa nhận vào thư mục Tải xuống của điện thoại. Trùng tên thì Android tự thêm số. */
    AsyncFunction("saveToDownloads") { source: String, name: String, mime: String? ->
      val file = File(Uri.parse(source).path!!)
      val type = mime ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
      val resolver = context.contentResolver
      val target = resolver.insert(
        MediaStore.Downloads.EXTERNAL_CONTENT_URI,
        ContentValues().apply {
          put(MediaStore.Downloads.DISPLAY_NAME, name)
          put(MediaStore.Downloads.MIME_TYPE, type ?: "application/octet-stream")
          put(MediaStore.Downloads.IS_PENDING, 1)
        },
      ) ?: throw IllegalStateException("Không ghi được vào thư mục Tải xuống")
      try {
        resolver.openOutputStream(target)!!.use { out -> file.inputStream().use { it.copyTo(out) } }
        resolver.update(target, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
      } catch (error: Exception) {
        resolver.delete(target, null, null)
        throw error
      }
      file.delete()
      target.toString()
    }

    /** Mở file đã lưu bằng app hợp với nó. */
    AsyncFunction("openSaved") { saved: String ->
      val uri = Uri.parse(saved)
      val view = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, context.contentResolver.getType(uri))
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      context.startActivity(Intent.createChooser(view, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }
}
