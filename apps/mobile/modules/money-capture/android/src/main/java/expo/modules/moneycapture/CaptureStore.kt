package expo.modules.moneycapture

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private const val MAX_WAITING = 200

data class CaptureConfig(val baseUrl: String, val token: String, val accounts: Map<String, String>)

/**
 * App-private, Keystore-encrypted storage for capture settings and messages waiting to reach
 * your own server. Nothing here is ever logged.
 */
class CaptureStore(context: Context) {
  private val prefs = context.applicationContext.getSharedPreferences("money_capture", Context.MODE_PRIVATE)

  fun allowed(): Set<String> = synchronized(lock) {
    val array = JSONArray(get("allowed") ?: "[]")
    (0 until array.length()).map { array.optString(it) }.filter { it.isNotBlank() }.toSet()
  }

  fun setAllowed(apps: List<String>) = synchronized(lock) {
    val kept = readQueue().filter { it["app"] in apps }
    put("allowed", JSONArray(apps).toString())
    writeQueue(kept)
  }

  fun configure(baseUrl: String, token: String, accounts: Map<String, String>) = synchronized(lock) {
    val cleanUrl = baseUrl.trim().trimEnd('/')
    val cleanToken = token.trim()
    if (!cleanUrl.startsWith("https://", ignoreCase = true) || cleanToken.isBlank()) {
      // Without HTTPS the listener only queues alerts for the open app to send; the token is not kept.
      remove("config")
      if (cleanUrl.isNotBlank() && cleanToken.isNotBlank()) put("active", "1") else remove("active")
      return@synchronized
    }
    val mapping = JSONObject()
    accounts.forEach { (app, accountId) -> if (accountId.isNotBlank()) mapping.put(app, accountId) }
    val config = JSONObject()
      .put("baseUrl", cleanUrl)
      .put("token", cleanToken)
      .put("accounts", mapping)
    put("config", config.toString())
    put("active", "1")
  }

  fun config(): CaptureConfig? = synchronized(lock) {
    val raw = get("config") ?: return@synchronized null
    try {
      val json = JSONObject(raw)
      val baseUrl = json.optString("baseUrl").trim().trimEnd('/')
      val token = json.optString("token").trim()
      if (baseUrl.isBlank() || token.isBlank()) return@synchronized null
      val accounts = mutableMapOf<String, String>()
      val mapping = json.optJSONObject("accounts")
      if (mapping != null) {
        mapping.keys().forEach { app ->
          val value = mapping.optString(app)
          if (value.isNotBlank()) accounts[app] = value
        }
      }
      CaptureConfig(baseUrl, token, accounts)
    } catch (e: Exception) {
      null
    }
  }

  /** Signs out: waiting messages and the device token are forgotten; app choices stay. */
  fun clearSession() = synchronized(lock) {
    remove("config")
    remove("active")
    writeQueue(emptyList())
  }

  /** Apps that have shown a money message. Only their names are kept until you allow them. */
  fun seen(): List<Map<String, String>> = synchronized(lock) {
    val seen = try {
      JSONObject(get("seen") ?: "{}")
    } catch (e: Exception) {
      JSONObject()
    }
    seen.keys().asSequence().map { mapOf("app" to it, "label" to seen.optString(it)) }.toList()
  }

  /**
   * Keeps a money message from an allowed app for immediate upload. Returns the stored item,
   * or null when the app is not allowed, the message is a secret, or capture is signed out.
   */
  fun offer(app: String, label: String, title: String, text: String, postedAt: Long): Map<String, String>? = synchronized(lock) {
    val whole = "$title $text"
    if (!CaptureRules.mentionsMoney(whole) || CaptureRules.isSecret(whole)) return@synchronized null

    val seen = try {
      JSONObject(get("seen") ?: "{}")
    } catch (e: Exception) {
      JSONObject()
    }
    seen.put(app, label)
    put("seen", seen.toString())

    if (app !in allowed()) return@synchronized null
    // Queue while signed in, either for native HTTPS upload or for the app to send when HTTP is used.
    if (config() == null && get("active") != "1") return@synchronized null

    val safeTitle = CaptureRules.scrub(title).take(200)
    val safeText = CaptureRules.scrub(text).take(1000)
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    val keyText = "$safeTitle $safeText"
    val id = "$app|${postedAt / 60000}|${keyText.hashCode()}"
    val queue = readQueue().filter { it["id"] != id }
    val item = mapOf(
      "id" to id,
      "app" to app,
      "title" to safeTitle,
      "text" to safeText,
      "postedAt" to format.format(Date(postedAt)),
    )
    writeQueue((queue + item).takeLast(MAX_WAITING))
    item
  }

  fun queue(): List<Map<String, String>> = synchronized(lock) { readQueue() }

  fun remove(ids: List<String>) = synchronized(lock) {
    if (ids.isEmpty()) return@synchronized
    val drop = ids.toSet()
    writeQueue(readQueue().filter { it["id"] !in drop })
  }

  private fun readQueue(): List<Map<String, String>> {
    val array = try {
      JSONArray(get("queue") ?: "[]")
    } catch (e: Exception) {
      JSONArray()
    }
    return (0 until array.length()).mapNotNull { i ->
      val item = array.optJSONObject(i) ?: return@mapNotNull null
      item.keys().asSequence().associateWith { item.optString(it) }
    }
  }

  private fun writeQueue(items: List<Map<String, String>>) {
    put("queue", JSONArray(items.map { JSONObject(it) }).toString())
  }

  private fun get(key: String): String? {
    val raw = prefs.getString(key, null) ?: return null
    return CaptureCrypto.open(raw)
  }

  private fun put(key: String, value: String) {
    val sealed = CaptureCrypto.seal(value) ?: return
    prefs.edit().putString(key, sealed).commit()
  }

  private fun remove(key: String) {
    prefs.edit().remove(key).commit()
  }

  companion object {
    private val lock = Any()
  }
}
