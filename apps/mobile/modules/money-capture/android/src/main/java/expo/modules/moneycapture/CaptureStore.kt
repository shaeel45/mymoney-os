package expo.modules.moneycapture

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private const val MAX_WAITING = 200

/** App-private storage for messages waiting to be sent to your own server. */
class CaptureStore(context: Context) {
  private val prefs = context.applicationContext.getSharedPreferences("money_capture", Context.MODE_PRIVATE)

  fun allowed(): Set<String> = prefs.getStringSet("allowed", emptySet()) ?: emptySet()

  fun setAllowed(apps: List<String>) = synchronized(lock) {
    val kept = read("queue").filter { it["app"] in apps }
    prefs.edit().putStringSet("allowed", apps.toSet()).putString("queue", write(kept)).apply()
  }

  /** Apps that have shown a money message. Only their names are kept until you allow them. */
  fun seen(): List<Map<String, String>> {
    val seen = JSONObject(prefs.getString("seen", "{}") ?: "{}")
    return seen.keys().asSequence().map { mapOf("app" to it, "label" to seen.getString(it)) }.toList()
  }

  fun offer(app: String, label: String, title: String, text: String, postedAt: Long) = synchronized(lock) {
    val whole = "$title $text"
    if (!CaptureRules.mentionsMoney(whole) || CaptureRules.isSecret(whole)) return@synchronized
    val seen = JSONObject(prefs.getString("seen", "{}") ?: "{}")
    seen.put(app, label)
    prefs.edit().putString("seen", seen.toString()).apply()
    if (app !in allowed()) return@synchronized

    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    val id = "$app|${postedAt / 60000}|${whole.hashCode()}"
    val queue = read("queue").filter { it["id"] != id }
    val item = mapOf("id" to id, "app" to app, "title" to title.take(200), "text" to text.take(1000), "postedAt" to format.format(Date(postedAt)))
    prefs.edit().putString("queue", write((queue + item).takeLast(MAX_WAITING))).apply()
  }

  fun queue(): List<Map<String, String>> = synchronized(lock) { read("queue") }

  fun remove(ids: List<String>) = synchronized(lock) {
    prefs.edit().putString("queue", write(read("queue").filter { it["id"] !in ids })).apply()
  }

  private fun read(key: String): List<Map<String, String>> {
    val array = JSONArray(prefs.getString(key, "[]") ?: "[]")
    return (0 until array.length()).map { i ->
      val item = array.getJSONObject(i)
      item.keys().asSequence().associateWith { item.getString(it) }
    }
  }

  private fun write(items: List<Map<String, String>>): String = JSONArray(items.map { JSONObject(it) }).toString()

  companion object {
    private val lock = Any()
  }
}
