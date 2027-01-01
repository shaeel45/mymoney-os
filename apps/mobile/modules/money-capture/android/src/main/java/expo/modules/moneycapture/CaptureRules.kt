package expo.modules.moneycapture

/** What may be kept from a notification. The server applies the same rules again. */
object CaptureRules {
  private val money = Regex("(\\bPKR|\\bRs\\.?)\\s*[0-9][0-9,]*|[0-9][0-9,]*(\\.[0-9]+)?\\s*(PKR|rupees)\\b", RegexOption.IGNORE_CASE)
  private val secret = Regex("\\b(otp|one[- ]?time|verification code|passcode|password|m?pin|cvv|do not share)\\b", RegexOption.IGNORE_CASE)

  fun mentionsMoney(text: String): Boolean = money.containsMatchIn(text)

  /** One-time codes, PINs and passwords are never stored, not even briefly. */
  fun isSecret(text: String): Boolean = secret.containsMatchIn(text)
}
