# Keep Wear OS services and activities instantiated by the system.
-keep class com.expoxr.limitlight.wear.data.SnapshotListenerService { *; }
-keep class com.expoxr.limitlight.wear.tile.LimitLightTileService { *; }
-keep class com.expoxr.limitlight.wear.complication.LimitLightComplicationService { *; }
-keep class com.expoxr.limitlight.wear.complication.ComplicationConfigActivity { *; }
