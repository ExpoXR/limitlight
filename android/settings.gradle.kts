pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "limitlight"

include(":core", ":app", ":wear")
// The Wear OS module keeps its own top-level folder (limitlight/wearos/).
project(":wear").projectDir = file("../wearos")
