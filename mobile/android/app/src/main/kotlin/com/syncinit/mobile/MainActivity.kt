// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import com.syncinit.mobile.ui.SyncInItApp

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { SyncInItApp() }
    }
}
