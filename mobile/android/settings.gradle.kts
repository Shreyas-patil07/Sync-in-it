// SPDX-License-Identifier: Apache-2.0
pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        maven {
            url = uri("https://jitpack.io")
            content { includeGroup("com.github.Shreyas-patil07") }
        }
    }
}
rootProject.name = "sync-in-it-native-android"
include(":app")
