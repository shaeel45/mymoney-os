package expo.modules.moneycapture

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Retries waiting alerts when the phone has a connection again, backing off between attempts. */
class CaptureWorker(appContext: Context, params: WorkerParameters) : Worker(appContext, params) {
  override fun doWork(): Result = when (CaptureUploader.uploadPending(applicationContext)) {
    UploadStatus.DONE -> Result.success()
    UploadStatus.RETRY -> Result.retry()
    UploadStatus.STOP -> Result.failure()
  }

  companion object {
    private const val WORK_NAME = "money-capture-upload"

    fun enqueue(context: Context) {
      val request = OneTimeWorkRequestBuilder<CaptureWorker>()
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
        .build()
      WorkManager.getInstance(context.applicationContext)
        .enqueueUniqueWork(WORK_NAME, ExistingWorkPolicy.REPLACE, request)
    }

    fun cancel(context: Context) {
      WorkManager.getInstance(context.applicationContext).cancelUniqueWork(WORK_NAME)
    }
  }
}
