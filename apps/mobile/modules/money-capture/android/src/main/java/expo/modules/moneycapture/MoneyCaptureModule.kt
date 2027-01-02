package expo.modules.moneycapture

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MoneyCaptureModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("MoneyCapture")

    Function("isAccessGranted") {
      val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: ""
      enabled.split(":").any { ComponentName.unflattenFromString(it)?.packageName == context.packageName }
    }

    Function("openAccessSettings") {
      context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    Function("getSeenApps") { CaptureStore(context).seen() }
    Function("getAllowedApps") { CaptureStore(context).allowed().toList() }
    Function("setAllowedApps") { apps: List<String> -> CaptureStore(context).setAllowed(apps) }
    Function("getCaptured") { CaptureStore(context).queue() }
    Function("removeCaptured") { ids: List<String> -> CaptureStore(context).remove(ids) }

    /** Saves the server address and device token so the listener can post without JavaScript. */
    Function("configure") { baseUrl: String, deviceToken: String, accounts: Map<String, String> ->
      val store = CaptureStore(context)
      store.configure(baseUrl, deviceToken, accounts)
      if (store.queue().isNotEmpty()) CaptureUploader.uploadAsync(context)
    }
    Function("clearSession") {
      CaptureStore(context).clearSession()
      CaptureWorker.cancel(context)
    }
    Function("syncNow") { CaptureUploader.uploadAsync(context) }

    AsyncFunction("recognizeText") { uri: String, promise: Promise ->
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      recognizer.process(InputImage.fromFilePath(context, Uri.parse(uri)))
        .addOnSuccessListener { result -> promise.resolve(rows(result)) }
        .addOnFailureListener { e -> promise.reject(CodedException("OCR_FAILED", "The photo could not be read", e)) }
        .addOnCompleteListener { recognizer.close() }
    }
  }

  /** Joins text on the same printed line, so a "Total" and its figure in another column stay together. */
  private fun rows(result: Text): List<String> {
    val lines = result.textBlocks.flatMap { it.lines }.sortedBy { it.boundingBox?.centerY() ?: 0 }
    val rows = mutableListOf<MutableList<Text.Line>>()
    for (line in lines) {
      val box = line.boundingBox
      val first = rows.lastOrNull()?.first()?.boundingBox
      if (box != null && first != null && box.centerY() - first.centerY() < first.height() / 2) rows.last().add(line)
      else rows.add(mutableListOf(line))
    }
    return rows.map { row -> row.sortedBy { it.boundingBox?.left ?: 0 }.joinToString(" ") { it.text } }
  }
}
