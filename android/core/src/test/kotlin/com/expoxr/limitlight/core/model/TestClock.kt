package com.expoxr.limitlight.core.model

import java.time.Instant

/** Fixed clock shared with the Windows tests (windows/test/helpers.js). */
val NOW: Long = Instant.parse("2026-11-06T12:00:00Z").toEpochMilli()

const val MIN = 60_000L
