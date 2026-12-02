// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NativeAppUpdaterTest {
    @Test
    fun extractsReleaseMetadataFromHtmlComment() {
        val body = """
            Release notes

            <!-- syncinit-update:{"versionCode":8,"versionName":"0.2.6-preview.1","sha256":"abc"} -->

            More notes.
        """.trimIndent()

        assertEquals(
            """{"versionCode":8,"versionName":"0.2.6-preview.1","sha256":"abc"}""",
            extractUpdateMetadataJson(body),
        )
    }

    @Test
    fun extractsNestedJsonAndIgnoresBracesInsideStrings() {
        val json = """{"meta":{"count":2},"note":"a } brace and an \"escaped quote\""}"""
        val body = "<!-- syncinit-update:$json -->"

        assertEquals(json, extractUpdateMetadataJson(body))
    }

    @Test
    fun ignoresMarkersOutsideHtmlComments() {
        assertNull(extractUpdateMetadataJson("syncinit-update:{\"versionCode\":8}"))
    }

    @Test
    fun rejectsIncompleteMetadata() {
        assertNull(extractUpdateMetadataJson("<!-- syncinit-update:{\"versionCode\":8 -->"))
    }
}
