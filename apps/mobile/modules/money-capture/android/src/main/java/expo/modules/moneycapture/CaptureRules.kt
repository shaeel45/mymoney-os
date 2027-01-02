package expo.modules.moneycapture

/** What may be kept from a notification. The server applies the same rules again. */
object CaptureRules {
  private val money = Regex("(\\bPKR|\\bRs\\.?)\\s*[0-9][0-9,]*|[0-9][0-9,]*(\\.[0-9]+)?\\s*(PKR|rupees)\\b", RegexOption.IGNORE_CASE)
  private val secret = Regex("\\b(otp|one[- ]?time|verification code|passcode|password|m?pin|cvv|do not share)\\b", RegexOption.IGNORE_CASE)
  private val iban = Regex("\\bPK\\d{2}[A-Z]{4}[0-9A-Z]{8,}\\b", RegexOption.IGNORE_CASE)
  private val card = Regex("\\b\\d{4}(?:[ -]?\\d{4}){3}\\b")
  private val account = Regex("(?i)\\b(account|a/c|acct|iban)\\b([^0-9]{0,12})(\\d[\\d -]{4,}\\d)")
  private val phone = Regex("\\b03\\d{2}[ -]?\\d{7}\\b")

  fun mentionsMoney(text: String): Boolean = money.containsMatchIn(text)

  /** One-time codes, PINs and passwords are never stored, not even briefly. */
  fun isSecret(text: String): Boolean = secret.containsMatchIn(text)

  /** Account, IBAN, card and phone numbers are removed before the message is kept. */
  fun scrub(text: String): String = text
    .replace(iban, "••••")
    .replace(card, "••••")
    .replace(account) { match -> "${match.groupValues[1]}${match.groupValues[2]}••••" }
    .replace(phone, "••••")
}
