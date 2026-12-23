package com.expoxr.limitlight.dream

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.util.AttributeSet
import android.view.View
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.RingSlot
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.fmtReset
import com.expoxr.limitlight.core.model.highestRisk
import com.expoxr.limitlight.core.model.levelText
import com.expoxr.limitlight.core.model.parseHexColor
import com.expoxr.limitlight.core.model.selectTileRings
import com.expoxr.limitlight.core.model.sessionWindow
import com.expoxr.limitlight.core.model.windows
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Lightweight OLED-friendly Canvas view rendering up to 3 concentric AI usage arcs and a centered
 * highest-risk readout for the LimitLight Android Screensaver ([LimitLightDreamService]).
 */
class DreamRingsView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : View(context, attrs) {

    private var rings: List<RingSlot> = emptyList()
    private var heroTitle: String = "LimitLight"
    private var heroValue: String = "--"
    private var heroStatus: String = "No AI linked"
    private var heroColor: Int = ExpoTokens.Dark.signature.toInt()
    private var statusColor: Int = ExpoTokens.Dark.muted.toInt()

    private val density = resources.displayMetrics.density
    private val arcRect = RectF()

    private val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        color = ExpoTokens.Dark.surfaceStrong.toInt()
    }
    private val progressPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
    }
    private val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        color = ExpoTokens.Dark.muted.toInt()
        textSize = 13f * density
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    private val valuePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        textSize = 36f * density
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    private val statusPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        textSize = 12f * density
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }

    fun render(snapshot: Snapshot?, nowMs: Long) {
        val slots = snapshot?.let { selectTileRings(it, maxRings = 3) }.orEmpty()
        rings = slots

        if (snapshot == null || slots.isEmpty()) {
            heroTitle = "LimitLight"
            heroValue = "--"
            heroStatus = "Link AI in app"
            heroColor = ExpoTokens.Dark.signature.toInt()
            statusColor = ExpoTokens.Dark.muted.toInt()
            invalidate()
            return
        }

        val entries = snapshot.providers
            .map { it.toEntry() }
            .filter { it.state.status != Status.UNLINKED }
        val hero = highestRisk(entries) ?: entries.first()
        val sessionWin = hero.state.sessionWindow
        val worstWin = hero.state.windows.maxByOrNull { it.pct ?: -1.0 }
        val win = when {
            worstWin == null -> sessionWin
            sessionWin?.pct != null && worstWin.pct != null && sessionWin.pct == worstWin.pct -> sessionWin
            else -> worstWin
        }
        val pct = win?.pct
        val level = if (hero.state.status == Status.CURRENT || hero.state.status == Status.STALE) {
            snapshot.thresholds.level(pct)
        } else {
            Level.NORMAL
        }
        val stale = hero.state.status == Status.STALE

        heroTitle = if (win != null && win != sessionWin && win.label.isNotBlank()) {
            "${hero.name} · ${win.label}"
        } else {
            hero.name
        }
        heroValue = when {
            pct == null -> if (hero.state.status == Status.LOADING) "..." else "--"
            stale -> "${pct.roundToInt()}%*"
            level == Level.CRIT -> "${pct.roundToInt()}%!"
            else -> "${pct.roundToInt()}%"
        }
        heroStatus = when {
            stale -> "Stale"
            hero.state.status == Status.ERROR -> hero.state.error?.message ?: "Error"
            hero.state.status == Status.LOADING -> "Loading..."
            level != Level.NORMAL -> levelText(level)
            else -> fmtReset(win?.resetsAt, nowMs).ifEmpty { "Current" }
        }
        heroColor = when (level) {
            Level.CRIT -> ExpoTokens.Dark.danger.toInt()
            Level.WARN -> ExpoTokens.Dark.warning.toInt()
            Level.NORMAL -> ExpoTokens.Dark.text.toInt()
        }
        statusColor = when {
            stale || hero.state.status == Status.ERROR -> ExpoTokens.Dark.warning.toInt()
            level == Level.CRIT -> ExpoTokens.Dark.danger.toInt()
            level == Level.WARN -> ExpoTokens.Dark.warning.toInt()
            else -> ExpoTokens.Dark.muted.toInt()
        }
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val minDim = min(width, height).toFloat()
        if (minDim <= 0f) return

        val cx = width / 2f
        val cy = height / 2f
        val strokePx = 8f * density
        val gapPx = 5f * density
        val baseMargin = 10f * density

        trackPaint.strokeWidth = strokePx
        progressPaint.strokeWidth = strokePx

        if (rings.isEmpty()) {
            val inset = baseMargin + strokePx / 2f
            val r = minDim / 2f - inset
            arcRect.set(cx - r, cy - r, cx + r, cy + r)
            canvas.drawArc(arcRect, 0f, 360f, false, trackPaint)
            progressPaint.color = ExpoTokens.Dark.signature.toInt()
            progressPaint.alpha = 110
            canvas.drawArc(arcRect, -90f, 110f, false, progressPaint)
        } else {
            rings.forEachIndexed { idx, ring ->
                val inset = baseMargin + strokePx / 2f + idx * (strokePx + gapPx)
                val r = minDim / 2f - inset
                if (r <= 0f) return@forEachIndexed
                arcRect.set(cx - r, cy - r, cx + r, cy + r)
                canvas.drawArc(arcRect, 0f, 360f, false, trackPaint)

                val sweep = ((ring.pct ?: 0.0).coerceIn(0.0, 100.0) / 100.0 * 360.0).toFloat()
                if (sweep > 0.5f) {
                    val col = when (ring.level) {
                        Level.CRIT -> ExpoTokens.Dark.danger.toInt()
                        Level.WARN -> ExpoTokens.Dark.warning.toInt()
                        Level.NORMAL -> parseHexColor(ring.colorHex, ExpoTokens.Dark.signature).toInt()
                    }
                    progressPaint.color = col
                    progressPaint.alpha = if (ring.isStale) 140 else 255
                    canvas.drawArc(arcRect, -90f, sweep, false, progressPaint)
                }
            }
        }

        valuePaint.color = heroColor
        statusPaint.color = statusColor
        canvas.drawText(heroTitle, cx, cy - 22f * density, titlePaint)
        canvas.drawText(heroValue, cx, cy + 12f * density, valuePaint)
        canvas.drawText(heroStatus, cx, cy + 32f * density, statusPaint)
    }
}
