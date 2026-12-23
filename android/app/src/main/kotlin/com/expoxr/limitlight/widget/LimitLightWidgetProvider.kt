package com.expoxr.limitlight.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import com.expoxr.limitlight.MainActivity
import com.expoxr.limitlight.R
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.fmtAgo
import com.expoxr.limitlight.core.model.fmtReset
import com.expoxr.limitlight.core.model.hasData
import com.expoxr.limitlight.core.model.levelText
import com.expoxr.limitlight.core.model.parseHexColor
import com.expoxr.limitlight.core.model.riskOrder
import com.expoxr.limitlight.core.model.sessionWindow
import com.expoxr.limitlight.core.model.windows
import com.expoxr.limitlight.data.LimitLightRepository
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Android home-screen widget displaying up to 3 highest-risk linked AI usage limits with live
 * percentages, non-colour status cues, reset countdowns, and a one-tap Refresh action.
 */
class LimitLightWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        val snapshot = LimitLightRepository.get(context).buildCurrentSnapshot()
        val now = System.currentTimeMillis()
        for (id in appWidgetIds) {
            appWidgetManager.updateAppWidget(id, buildRemoteViews(context, snapshot, now))
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == ACTION_REFRESH) {
            val pendingResult = goAsync()
            CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
                try {
                    LimitLightRepository.get(context.applicationContext).refreshAll(force = true)
                    updateAll(context.applicationContext)
                } finally {
                    pendingResult.finish()
                }
            }
        }
    }

    companion object {
        const val ACTION_REFRESH = "com.expoxr.limitlight.widget.ACTION_REFRESH"

        private val ROW_IDS = intArrayOf(R.id.widget_row_0, R.id.widget_row_1, R.id.widget_row_2)
        private val NAME_IDS = intArrayOf(R.id.widget_name_0, R.id.widget_name_1, R.id.widget_name_2)
        private val META_IDS = intArrayOf(R.id.widget_meta_0, R.id.widget_meta_1, R.id.widget_meta_2)
        private val PCT_IDS = intArrayOf(R.id.widget_pct_0, R.id.widget_pct_1, R.id.widget_pct_2)
        private val BAR_IDS = intArrayOf(R.id.widget_bar_0, R.id.widget_bar_1, R.id.widget_bar_2)

        fun updateAll(context: Context) {
            val app = context.applicationContext
            val manager = AppWidgetManager.getInstance(app) ?: return
            val ids = manager.getAppWidgetIds(ComponentName(app, LimitLightWidgetProvider::class.java))
            if (ids.isEmpty()) return
            val snapshot = LimitLightRepository.get(app).buildCurrentSnapshot()
            val now = System.currentTimeMillis()
            val views = buildRemoteViews(app, snapshot, now)
            for (id in ids) {
                manager.updateAppWidget(id, views)
            }
        }

        private fun buildRemoteViews(context: Context, snapshot: Snapshot, nowMs: Long): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_limitlight)
            val dark = snapshot.theme == Theme.DARK
            val textColor = (if (dark) ExpoTokens.Dark.text else ExpoTokens.Light.text).toInt()
            val mutedColor = (if (dark) ExpoTokens.Dark.muted else ExpoTokens.Light.muted).toInt()
            val sigColor = (if (dark) ExpoTokens.Dark.signature else ExpoTokens.Light.signature).toInt()
            val warnColor = (if (dark) ExpoTokens.Dark.warning else ExpoTokens.Light.warning).toInt()
            val critColor = (if (dark) ExpoTokens.Dark.danger else ExpoTokens.Light.danger).toInt()
            val trackColor = (if (dark) ExpoTokens.Dark.surfaceStrong else ExpoTokens.Light.surfaceStrong).toInt()

            views.setInt(
                R.id.widget_root,
                "setBackgroundResource",
                if (dark) R.drawable.widget_bg_dark else R.drawable.widget_bg_light,
            )
            views.setTextColor(R.id.widget_title, sigColor)
            views.setTextColor(R.id.widget_subtitle, mutedColor)
            views.setTextColor(R.id.widget_empty, mutedColor)
            views.setTextColor(R.id.widget_more, mutedColor)

            // Tapping anywhere on the widget opens the main app.
            val openIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val openPending = PendingIntent.getActivity(
                context,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_root, openPending)

            // Tapping Refresh triggers an async refresh broadcast.
            val refreshIntent = Intent(context, LimitLightWidgetProvider::class.java).apply {
                action = ACTION_REFRESH
            }
            val refreshPending = PendingIntent.getBroadcast(
                context,
                1,
                refreshIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_refresh_btn, refreshPending)

            val entries = riskOrder(
                snapshot.providers
                    .map { it.toEntry() }
                    .filter { it.state.status != Status.UNLINKED },
            )
            val thresholds = snapshot.thresholds

            if (entries.isEmpty()) {
                views.setTextViewText(R.id.widget_subtitle, context.getString(R.string.widget_empty_hint))
                views.setViewVisibility(R.id.widget_empty, View.VISIBLE)
                views.setViewVisibility(R.id.widget_more, View.GONE)
                for (rowId in ROW_IDS) views.setViewVisibility(rowId, View.GONE)
                return views
            }

            views.setTextViewText(R.id.widget_subtitle, "Updated ${fmtAgo(snapshot.updatedAt, nowMs)}")
            views.setViewVisibility(R.id.widget_empty, View.GONE)

            val visible = entries.take(ROW_IDS.size)
            for (i in ROW_IDS.indices) {
                if (i >= visible.size) {
                    views.setViewVisibility(ROW_IDS[i], View.GONE)
                    continue
                }
                val entry = visible[i]
                val state = entry.state
                val sessionWin = state.sessionWindow
                val worstWin = state.windows.maxByOrNull { it.pct ?: -1.0 }
                val win = when {
                    worstWin == null -> sessionWin
                    sessionWin?.pct != null && worstWin.pct != null && sessionWin.pct == worstWin.pct -> sessionWin
                    else -> worstWin
                }
                val pct = win?.pct
                val level = if (state.hasData) thresholds.level(pct) else Level.NORMAL
                val stale = state.status == Status.STALE

                val titleText = if (win != null && win != sessionWin && win.label.isNotBlank()) {
                    "${entry.name} · ${win.label}"
                } else {
                    entry.name
                }
                val pctText = when {
                    pct == null -> if (state.status == Status.LOADING) "..." else "--"
                    stale -> "${pct.roundToInt()}%*"
                    level == Level.CRIT -> "${pct.roundToInt()}%!"
                    else -> "${pct.roundToInt()}%"
                }
                val metaText = when {
                    stale -> "Stale"
                    state.status == Status.ERROR -> state.error?.message ?: "Error"
                    state.status == Status.LOADING -> "Loading..."
                    level != Level.NORMAL -> levelText(level)
                    else -> fmtReset(win?.resetsAt, nowMs)
                }
                val valueColor = when {
                    level == Level.CRIT -> critColor
                    level == Level.WARN || stale || state.status == Status.ERROR -> warnColor
                    else -> textColor
                }
                val barColor = when (level) {
                    Level.CRIT -> critColor
                    Level.WARN -> warnColor
                    Level.NORMAL -> parseHexColor(
                        entry.color,
                        if (dark) ExpoTokens.Dark.signature else ExpoTokens.Light.signature,
                    ).toInt()
                }

                views.setViewVisibility(ROW_IDS[i], View.VISIBLE)
                views.setTextViewText(NAME_IDS[i], titleText)
                views.setTextColor(NAME_IDS[i], textColor)
                views.setTextViewText(META_IDS[i], metaText)
                views.setTextColor(META_IDS[i], if (level != Level.NORMAL || stale) valueColor else mutedColor)
                views.setTextViewText(PCT_IDS[i], pctText)
                views.setTextColor(PCT_IDS[i], valueColor)
                views.setProgressBar(
                    BAR_IDS[i],
                    100,
                    (pct ?: 0.0).coerceIn(0.0, 100.0).roundToInt(),
                    false,
                )
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    views.setColorStateList(BAR_IDS[i], "setProgressTintList", ColorStateList.valueOf(barColor))
                    views.setColorStateList(BAR_IDS[i], "setProgressBackgroundTintList", ColorStateList.valueOf(trackColor))
                }
            }

            val overflow = entries.size - visible.size
            if (overflow > 0) {
                views.setViewVisibility(R.id.widget_more, View.VISIBLE)
                views.setTextViewText(R.id.widget_more, "+$overflow more in LimitLight")
            } else {
                views.setViewVisibility(R.id.widget_more, View.GONE)
            }
            return views
        }
    }
}
