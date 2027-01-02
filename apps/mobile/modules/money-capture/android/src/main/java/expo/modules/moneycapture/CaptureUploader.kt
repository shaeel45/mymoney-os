package expo.modules.moneycapture

import android.content.Context
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

internal enum class UploadStatus { DONE, RETRY, STOP }

/**
 * Sends captured bank alerts straight to the API over HTTPS with the device token. No React
 * Native code or UI needs to be running for this to work.
 */
internal object CaptureUploader {
  private val JSON = "application/json; charset=utf-8".toMediaType()
  private val client = OkHttpClient.Builder()
    .connectTimeout(10, TimeUnit.SECONDS)
    .writeTimeout(10, TimeUnit.SECONDS)
    .readTimeout(20, TimeUnit.SECONDS)
    .callTimeout(30, TimeUnit.SECONDS)
    .build()
  private val executor = Executors.newSingleThreadExecutor()
  private val lock = Any()

  fun uploadAsync(context: Context) {
    val appContext = context.applicationContext
    executor.execute {
      try {
        if (uploadPending(appContext) == UploadStatus.RETRY) CaptureWorker.enqueue(appContext)
      } catch (e: Exception) {
        CaptureWorker.enqueue(appContext)
      }
    }
  }

  /** Sends waiting items in groups of 50. An item leaves the store only after the server accepted it. */
  fun uploadPending(context: Context): UploadStatus = synchronized(lock) {
    val store = CaptureStore(context)
    val config = store.config() ?: return@synchronized UploadStatus.STOP
    if (!config.baseUrl.startsWith("https://", ignoreCase = true) || config.token.isBlank()) {
      return@synchronized UploadStatus.STOP
    }
    var outcome: UploadStatus? = null
    while (outcome == null) {
      val queue = store.queue()
      if (queue.isEmpty()) {
        outcome = UploadStatus.DONE
        break
      }
      val batch = queue.take(50)
      val ids = batch.mapNotNull { it["id"] }
      val items = JSONArray()
      for (item in batch) {
        val entry = JSONObject()
          .put("app", item["app"] ?: "")
          .put("title", item["title"] ?: "")
          .put("text", item["text"] ?: "")
          .put("postedAt", item["postedAt"] ?: "")
        val accountId = config.accounts[item["app"]]
        if (!accountId.isNullOrBlank()) entry.put("accountId", accountId)
        items.put(entry)
      }
      val request = try {
        Request.Builder()
          .url("${config.baseUrl}/v1/suggestions/notifications")
          .header("Authorization", "Bearer ${config.token}")
          .post(JSONObject().put("items", items).toString().toRequestBody(JSON))
          .build()
      } catch (e: Exception) {
        outcome = UploadStatus.STOP
        break
      }
      outcome = try {
        client.newCall(request).execute().use { response ->
          when {
            response.isSuccessful -> {
              store.remove(ids)
              null
            }
            response.code == 401 || response.code == 403 || response.code == 404 -> UploadStatus.STOP
            response.code == 408 || response.code == 429 || response.code >= 500 -> UploadStatus.RETRY
            response.code >= 400 -> {
              // The server refused this text; sending the same item again cannot help.
              store.remove(ids)
              null
            }
            else -> UploadStatus.RETRY
          }
        }
      } catch (e: IOException) {
        UploadStatus.RETRY
      } catch (e: Exception) {
        UploadStatus.RETRY
      }
    }
    outcome ?: UploadStatus.DONE
  }
}
