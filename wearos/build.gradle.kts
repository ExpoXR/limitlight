plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.expoxr.limitlight"
    compileSdk = providers.gradleProperty("limitlight.compileSdk").get().toInt()

    defaultConfig {
        // Same applicationId as the phone app: the Wearable Data Layer pairs apps by package name.
        applicationId = "com.expoxr.limitlight"
        // Wear OS 3 (API 30) and newer.
        minSdk = 30
        targetSdk = providers.gradleProperty("limitlight.targetSdk").get().toInt()
        versionCode = providers.gradleProperty("limitlight.versionCode").get().toInt()
        versionName = providers.gradleProperty("limitlight.versionName").get()
    }

    buildFeatures {
        compose = true
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
        }
    }
}

dependencies {
    implementation(project(":core"))
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.wear.compose.material3)
    implementation(libs.androidx.activity.compose)
}
