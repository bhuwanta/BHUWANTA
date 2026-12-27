import java.util.Properties

plugins { id("com.android.application") }

// The signing key lives outside the repo. Without it the release build still works, but is unsigned.
val signingFile = file(System.getenv("CALLER_SIGNING_FILE") ?: "${System.getProperty("user.home")}/bhuwanta-android-signing/caller-signing.properties")
val signing = Properties().apply { if (signingFile.exists()) signingFile.inputStream().use { load(it) } }

android {
    namespace = "com.bhuwanta.caller"
    compileSdk = 37
    defaultConfig {
        applicationId = "com.bhuwanta.caller"
        minSdk = 26
        targetSdk = 35
        // Raise versionCode by 1 for every APK given to telecallers.
        versionCode = 1
        versionName = "1.0"
    }
    signingConfigs {
        if (signingFile.exists()) create("release") {
            storeFile = file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }
    buildFeatures { buildConfig = true }
    buildTypes {
        // The released app talks only to the live CRM, whatever a QR code says.
        release {
            buildConfigField("String", "ONLY_SERVER", "\"https://bhuwanta.com\"")
            signingConfig = signingConfigs.findByName("release")
            isMinifyEnabled = false
        }
        debug { buildConfigField("String", "ONLY_SERVER", "\"\"") }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("androidx.appcompat:appcompat:1.8.0")
    implementation("androidx.work:work-runtime:2.12.0")
    implementation("com.google.firebase:firebase-messaging:26.0.3")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    testImplementation("junit:junit:4.13.2")
}
