// Pure Kotlin/JVM on purpose: state model, backoff, parsers and the generated design tokens
// stay free of Android classes, so they test in plain JUnit against ../fixtures.
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

kotlin {
    jvmToolchain(21)
}

dependencies {
    implementation(libs.kotlinx.serialization.json)

    testImplementation(platform(libs.junit.bom))
    testImplementation(kotlin("test"))
    testImplementation(libs.junit.jupiter)
    testRuntimeOnly(libs.junit.platform.launcher)
}

tasks.test {
    useJUnitPlatform()
    // Tests read the shared synthetic fixtures; fixed TZ keeps date maths reproducible.
    systemProperty("limitlight.fixtures", rootDir.resolve("../fixtures").canonicalPath)
    environment("TZ", "UTC")
}
