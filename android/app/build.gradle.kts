plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

android {
    namespace = "com.expoxr.limitlight"
    compileSdk = providers.gradleProperty("limitlight.compileSdk").get().toInt()

    defaultConfig {
        applicationId = "com.expoxr.limitlight"
        minSdk = 26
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
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.activity.compose)
}
