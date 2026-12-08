// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.Typography
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.syncinit.mobile.R
import com.syncinit.mobile.network.NativeConnectionState
import com.syncinit.mobile.protocol.NativeChatMessage
import java.io.File
import java.text.DateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.log2
import kotlin.math.roundToInt

private val Page = Color(0xFF050610)
private val PanelColor = Color(0xFF0E1220)
private val PanelRaised = Color(0xFF141A2C)
private val Ink = Color(0xFFF4F5FF)
private val Muted = Color(0xFFAAB2CA)
private val Quiet = Color(0xFF7E89A8)
private val Line = Color(0x21D2DCFF)
private val Cyan = Color(0xFF20DFF2)
private val BrandGradient = listOf(
    Color(0xFF20DFF2),
    Color(0xFF2474FF),
    Color(0xFF8E39F5),
    Color(0xFFED35CF),
    Color(0xFFFF9C24),
)
private val BrandBrush = Brush.linearGradient(BrandGradient)

// Formula-based spacing: 0.75 × average font size × (1 + 0.6 × log2(lines)).
// Clamp extremes so long copy and tiny labels do not create oversized gaps.
private fun paddingForText(fontSizeSp: Float, lines: Int): Dp {
    val lineCount = lines.coerceAtLeast(1)
    val calculated = 0.75f * fontSizeSp * (1f + 0.6f * log2(lineCount.toFloat()))
    return calculated.coerceIn(8f, 24f).dp
}

private val ScreenPadding = paddingForText(14f, 2)
private val PanelPadding = paddingForText(12f, 2)
private val ContentGap = paddingForText(12f, 1)
private val SectionGap = paddingForText(14f, 2)
private val Geist = FontFamily(
    Font(R.font.geist_regular, FontWeight.Normal),
    Font(R.font.geist_medium, FontWeight.Medium),
    Font(R.font.geist_semibold, FontWeight.SemiBold),
    Font(R.font.geist_bold, FontWeight.Bold),
)
private val GeistMono = FontFamily(Font(R.font.geist_mono_regular, FontWeight.Normal))

private val BaseTypography = Typography()
private val BrandTypography = BaseTypography.copy(
    displayLarge = BaseTypography.displayLarge.copy(fontFamily = Geist),
    displayMedium = BaseTypography.displayMedium.copy(fontFamily = Geist),
    displaySmall = BaseTypography.displaySmall.copy(fontFamily = Geist),
    headlineLarge = BaseTypography.headlineLarge.copy(fontFamily = Geist),
    headlineMedium = BaseTypography.headlineMedium.copy(fontFamily = Geist),
    headlineSmall = BaseTypography.headlineSmall.copy(fontFamily = Geist),
    titleLarge = BaseTypography.titleLarge.copy(fontFamily = Geist),
    titleMedium = BaseTypography.titleMedium.copy(fontFamily = Geist),
    titleSmall = BaseTypography.titleSmall.copy(fontFamily = Geist),
    bodyLarge = BaseTypography.bodyLarge.copy(fontFamily = Geist),
    bodyMedium = BaseTypography.bodyMedium.copy(fontFamily = Geist),
    bodySmall = BaseTypography.bodySmall.copy(fontFamily = Geist),
    labelLarge = BaseTypography.labelLarge.copy(fontFamily = Geist),
    labelMedium = BaseTypography.labelMedium.copy(fontFamily = Geist),
    labelSmall = BaseTypography.labelSmall.copy(fontFamily = Geist),
)

@Composable
fun SyncInItApp(viewModel: SyncInItViewModel = viewModel()) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var chatOpen by remember { mutableStateOf(false) }
    var introStarted by remember { mutableStateOf(false) }
    var showIntro by remember { mutableStateOf(true) }
    var introWordmarkWidth by remember { mutableStateOf(0.dp) }

    var availableUpdate by remember { mutableStateOf<NativeAppUpdate?>(null) }
    var downloadedUpdate by remember { mutableStateOf<File?>(null) }
    var updateDownloading by remember { mutableStateOf(false) }
    var updateMessage by remember { mutableStateOf<String?>(null) }
    val updateScope = rememberCoroutineScope()
    LaunchedEffect(Unit) {
        delay(2500)
        availableUpdate = NativeAppUpdater.checkForUpdate()
    }
    val handleUpdateAction = {
        val update = availableUpdate
        if (update != null) {
            val apk = downloadedUpdate
            if (apk == null) {
                updateDownloading = true
                updateMessage = "Downloading update…"
                updateScope.launch {
                    runCatching { NativeAppUpdater.download(update, context) }
                        .onSuccess {
                            downloadedUpdate = it
                            updateMessage = "Download complete. Ready to install."
                        }
                        .onFailure {
                            updateMessage = "Download failed. Check your connection and try again."
                        }
                    updateDownloading = false
                }
            } else {
                when (runCatching { NativeAppUpdater.install(context, apk) }.getOrNull()) {
                    UpdateInstallResult.PERMISSION_REQUIRED ->
                        updateMessage = "Allow installs from Sync In It in Android settings, then tap Install update again."
                    UpdateInstallResult.INSTALLER_OPENED ->
                        updateMessage = "Complete the installation in Android's installer."
                    null ->
                        updateMessage = "Could not open the installer. Try again."
                }
            }
        }
    }
    LaunchedEffect(Unit) {
        delay(1750)
        introStarted = true
    }
    val introProgress by animateFloatAsState(
        targetValue = if (introStarted) 1f else 0f,
        animationSpec = tween(650, easing = FastOutSlowInEasing),
        label = "brandIntro",
    )
    LaunchedEffect(introProgress) {
        if (introProgress >= 1f) showIntro = false
    }

    val notificationPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) {
        viewModel.connect()
    }
    val connectWithBackgroundAccess = {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            viewModel.connect()
        }
    }
    val openBackgroundSettings = {
        context.startActivity(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:${context.packageName}")
            },
        )
    }
    val audioPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            runCatching {
                context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            viewModel.uploadSelectedTrack(uri)
        }
    }
    val qrScannerOptions = remember {
        GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .enableAutoZoom()
            .build()
    }
    val scanRoomQr: () -> Unit = {
        GmsBarcodeScanning.getClient(context, qrScannerOptions)
            .startScan()
            .addOnSuccessListener { barcode ->
                val roomCode = SessionQr.parsePayload(barcode.rawValue)
                if (roomCode == null) {
                    Toast.makeText(context, "That is not a valid Sync In It session QR code.", Toast.LENGTH_LONG).show()
                } else {
                    viewModel.joinRoom(roomCode)
                }
            }
            .addOnFailureListener {
                Toast.makeText(context, "QR scanning is unavailable. Enter the room code manually.", Toast.LENGTH_LONG).show()
            }
        Unit
    }

    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Cyan,
            onPrimary = Page,
            background = Page,
            surface = PanelColor,
            surfaceVariant = PanelRaised,
            onSurface = Ink,
            onSurfaceVariant = Muted,
            onBackground = Ink,
            secondary = Color(0xFFB69BF7),
            outline = Line,
        ),
        typography = BrandTypography,
    ) {
        BoxWithConstraints(Modifier.fillMaxSize().background(Page)) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .imePadding()
                    .padding(
                        start = ScreenPadding,
                        top = ScreenPadding,
                        end = ScreenPadding,
                        bottom = if (state.connection == NativeConnectionState.IN_ROOM) 88.dp else ScreenPadding,
                    ),
                verticalArrangement = Arrangement.spacedBy(SectionGap),
            ) {
                BrandHeader(state.connection, viewModel::disconnect)

                availableUpdate?.let { update ->
                    Panel {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(
                                modifier = Modifier.weight(1f),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Text(
                                    "UPDATE AVAILABLE",
                                    color = Color(0xFF91EAF6),
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    letterSpacing = 1.3.sp,
                                )
                                Text(
                                    "Sync In It ${update.versionName}",
                                    color = Ink,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                        updateMessage?.let {
                            Text(it, color = Muted, fontSize = 11.sp, lineHeight = 16.sp)
                        }
                        BrandButton(
                            text = when {
                                updateDownloading -> "Downloading…"
                                downloadedUpdate != null -> "Install update"
                                else -> "Download update"
                            },
                            onClick = handleUpdateAction,
                            enabled = !updateDownloading,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = "Listen together.",
                            color = Ink,
                            fontSize = 30.sp,
                            lineHeight = 36.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = (-1.4).sp,
                        )
                        Spacer(Modifier.width(9.dp))
                        ConnectionIndicator(state.connection)
                    }
                    Text(
                        text = "One room. One shared timeline.",
                        color = Muted,
                        fontSize = 14.sp,
                    )
                }

                if (state.connection == NativeConnectionState.IN_ROOM) {
                    RoomContent(
                        state = state,
                        onUpload = { audioPicker.launch(arrayOf("audio/*")) },
                        onCatalogQueryChange = viewModel::onCatalogQueryChanged,
                        onSearchCatalog = viewModel::searchCatalog,
                        onAddCatalogTrack = viewModel::addCatalogTrack,
                        onSelectTrack = viewModel::selectTrack,
                        onPlay = viewModel::play,
                        onPause = viewModel::pause,
                        onSeekBy = viewModel::seekBy,
                        onSeekTo = viewModel::seekTo,
                        onTimingOffsetChange = viewModel::setTimingOffsetMs,
                        onSkipTrack = viewModel::skipTrack,
                        onLeave = viewModel::leaveRoom,
                        onCopyRoomCode = {
                            state.activeRoomCode?.let { code ->
                                val clipboard = context.getSystemService(ClipboardManager::class.java)
                                clipboard.setPrimaryClip(ClipData.newPlainText("Sync In It room code", code))
                            }
                        },
                        onShuffleTracks = viewModel::shuffleTracks,
                        onReorderTracks = viewModel::reorderTracks,
                        onLoopPlaylistChange = viewModel::setLoopPlaylistEnabled,
                    )
                } else {
                    EntryContent(
                        state = state,
                        onNameChange = viewModel::onUsernameChanged,
                        onRoomCodeChange = viewModel::onRoomCodeChanged,
                        onConnect = connectWithBackgroundAccess,
                        onCreateRoom = viewModel::createRoom,
                        onJoinRoom = viewModel::joinRoom,
                        onOpenSettings = openBackgroundSettings,
                        onScanQr = scanRoomQr,
                    )
                }

                if (state.connection == NativeConnectionState.IN_ROOM &&
                    state.message.isNotBlank() &&
                    state.message !in setOf(
                        "Clock synchronized. Audio can be scheduled when every device is ready.",
                        "Synchronized play command executed.",
                        "Synchronized pause command executed.",
                    )
                ) {
                    Text(
                        text = state.message,
                        color = Quiet,
                        fontSize = 11.sp,
                        lineHeight = 16.sp,
                    )
                }
            }

            if (chatOpen && state.connection == NativeConnectionState.IN_ROOM) {
                RoomChatSheet(
                    messages = state.chatMessages,
                    currentPeerId = state.peerId,
                    onDismiss = { chatOpen = false },
                    onSend = viewModel::sendChatMessage,
                )
            }

            if (state.connection == NativeConnectionState.IN_ROOM) {
                SmallFloatingActionButton(
                    onClick = { chatOpen = true },
                    modifier = Modifier.align(Alignment.BottomEnd).padding(end = 18.dp, bottom = 24.dp),
                    containerColor = PanelRaised,
                    contentColor = Ink,
                ) {
                    Icon(
                        imageVector = Icons.Outlined.ChatBubbleOutline,
                        contentDescription = "Open room chat",
                    )
                }
            }

            if (showIntro) {
                val density = LocalDensity.current
                val centerX = maxWidth / 2
                val centerY = maxHeight / 2
                val logoSize = androidx.compose.ui.unit.lerp(210.dp, 26.dp, introProgress)
                val logoX = androidx.compose.ui.unit.lerp(0.dp, 35.dp - centerX, introProgress)
                val logoY = androidx.compose.ui.unit.lerp(-51.dp, 37.dp - centerY, introProgress)
                val textX = androidx.compose.ui.unit.lerp(
                    0.dp,
                    58.dp + introWordmarkWidth / 2 - centerX,
                    introProgress,
                )
                val textY = androidx.compose.ui.unit.lerp(120.dp, 37.dp - centerY, introProgress)
                val textSize = androidx.compose.ui.unit.lerp(59.5.sp, 19.sp, introProgress)

                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Page),
                ) {
                    androidx.compose.foundation.Image(
                        painter = painterResource(R.drawable.sync_in_it_logo),
                        contentDescription = "Sync In It",
                        modifier = Modifier
                            .align(Alignment.Center)
                            .offset(x = logoX, y = logoY)
                            .size(logoSize),
                        contentScale = ContentScale.Fit,
                    )
                    Text(
                        text = buildAnnotatedString {
                            append("sync")
                            pushStyle(SpanStyle(brush = BrandBrush))
                            append("in")
                            pop()
                            append("it")
                        },
                        color = Ink,
                        fontFamily = Geist,
                        fontSize = textSize,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = (-1.2).sp,
                        modifier = Modifier
                            .align(Alignment.Center)
                            .onSizeChanged { introWordmarkWidth = with(density) { it.width.toDp() } }
                            .offset(x = textX, y = textY),
                    )
                }
            }
        }
    }
}

@Composable
private fun BrandHeader(connection: NativeConnectionState, onStopSession: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        androidx.compose.foundation.Image(
            painter = painterResource(R.drawable.sync_in_it_logo),
            contentDescription = "Sync In It",
            modifier = Modifier.size(26.dp),
            contentScale = ContentScale.Fit,
        )
        Text(
            text = buildAnnotatedString {
                append("sync")
                pushStyle(SpanStyle(brush = BrandBrush))
                append("in")
                pop()
                append("it")
            },
            color = Ink,
            fontFamily = Geist,
            fontSize = 19.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = (-1.2).sp,
        )
        Spacer(Modifier.weight(1f))
        StopSessionButton(
            enabled = connection != NativeConnectionState.DISCONNECTED &&
                connection != NativeConnectionState.FAILED,
            onClick = onStopSession,
        )
    }
}

@Composable
private fun ConnectionIndicator(connection: NativeConnectionState) {
    val (color, description) = when (connection) {
        NativeConnectionState.IN_ROOM -> Color(0xFF67E7C7) to "In room"
        NativeConnectionState.READY -> Color(0xFF8BE6A7) to "Online"
        NativeConnectionState.CONNECTING,
        NativeConnectionState.NEGOTIATING -> Color(0xFFFFC36F) to "Connecting"
        NativeConnectionState.DISCONNECTED,
        NativeConnectionState.FAILED -> Color(0xFF657080) to "Disconnected"
    }
    Box(
        modifier = Modifier
            .size(15.dp)
            .clip(CircleShape)
            .background(color.copy(alpha = 0.16f))
            .semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier
                .size(7.dp)
                .clip(CircleShape)
                .background(color),
        )
    }
}

@Composable
private fun StopSessionButton(enabled: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .heightIn(min = 40.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(if (enabled) Color(0xFF251B21) else Color.White.copy(alpha = 0.025f))
            .border(1.dp, if (enabled) Color(0xFF563642) else Line, RoundedCornerShape(10.dp))
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 7.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            "Stop session",
            color = if (enabled) Color(0xFFE5A0AC) else Quiet,
            fontSize = 10.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun EntryContent(
    state: SyncInItUiState,
    onNameChange: (String) -> Unit,
    onRoomCodeChange: (String) -> Unit,
    onConnect: () -> Unit,
    onCreateRoom: () -> Unit,
    onJoinRoom: () -> Unit,
    onOpenSettings: () -> Unit,
    onScanQr: () -> Unit,
) {
    when (state.connection) {
        NativeConnectionState.DISCONNECTED, NativeConnectionState.FAILED -> {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (state.connection == NativeConnectionState.FAILED && state.message.isNotBlank()) {
                    Text(state.message, color = Color(0xFFFFB5B8), fontSize = 12.sp, lineHeight = 18.sp)
                }
                BrandButton(
                    text = if (state.connection == NativeConnectionState.FAILED) "Try again" else "Connect",
                    onClick = onConnect,
                    modifier = Modifier.fillMaxWidth(),
                )
                TextButton(
                    onClick = onOpenSettings,
                    modifier = Modifier.align(Alignment.CenterHorizontally),
                ) {
                    Text("Background playback settings", color = Quiet, fontSize = 12.sp)
                }
            }
        }
        NativeConnectionState.CONNECTING, NativeConnectionState.NEGOTIATING -> {
            Panel {
                Text("Connecting to Sync In It…", color = Ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                Text("This usually takes a moment.", color = Muted, fontSize = 12.sp)
            }
        }
        NativeConnectionState.READY -> {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Panel {
                    Text("YOUR NAME", color = Quiet, fontSize = 9.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.4.sp)
                    OutlinedTextField(
                        value = state.username,
                        onValueChange = onNameChange,
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        placeholder = { Text("Listener", color = Quiet) },
                        colors = appFieldColors(),
                        shape = RoundedCornerShape(13.dp),
                    )
                    BrandButton(
                        text = "Create a room",
                        onClick = onCreateRoom,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.weight(1f).height(1.dp).background(Line))
                    Text("  OR JOIN  ", color = Quiet, fontSize = 9.sp, letterSpacing = 1.4.sp)
                    Box(Modifier.weight(1f).height(1.dp).background(Line))
                }
                Panel {
                    Text("ROOM CODE", color = Quiet, fontSize = 9.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.4.sp)
                    OutlinedTextField(
                        value = state.roomCodeInput,
                        onValueChange = onRoomCodeChange,
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        placeholder = { Text("Enter 8-character code", color = Quiet) },
                        colors = appFieldColors(),
                        shape = RoundedCornerShape(13.dp),
                        trailingIcon = {
                            IconButton(onClick = onScanQr) {
                                Icon(
                                    imageVector = Icons.Outlined.QrCodeScanner,
                                    contentDescription = "Scan session QR code",
                                    tint = Cyan,
                                )
                            }
                        },
                        keyboardOptions = KeyboardOptions(
                            capitalization = KeyboardCapitalization.Characters,
                            keyboardType = KeyboardType.Ascii,
                        ),
                    )
                    SoftButton(
                        text = "Join room",
                        enabled = state.roomCodeInput.length == 8,
                        onClick = onJoinRoom,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
        NativeConnectionState.IN_ROOM -> Unit
    }
}

@Composable
private fun RoomContent(
    state: SyncInItUiState,
    onUpload: () -> Unit,
    onCatalogQueryChange: (String) -> Unit,
    onSearchCatalog: () -> Unit,
    onAddCatalogTrack: (String) -> Unit,
    onSelectTrack: (String) -> Unit,
    onPlay: () -> Unit,
    onPause: () -> Unit,
    onSeekBy: (Long) -> Unit,
    onSeekTo: (Long) -> Unit,
    onTimingOffsetChange: (Int) -> Unit,
    onSkipTrack: (Int) -> Unit,
    onLeave: () -> Unit,
    onCopyRoomCode: () -> Unit,
    onShuffleTracks: () -> Unit,
    onReorderTracks: (List<String>) -> Unit,
    onLoopPlaylistChange: (Boolean) -> Unit,
) {
    val uriHandler = LocalUriHandler.current
    var showSessionQr by remember(state.activeRoomCode) { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(SectionGap)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Text(
                    text = if (state.role == "Host") "HOST ROOM" else "LISTENING ROOM",
                    color = Quiet,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 1.4.sp,
                )
                Text(
                    text = state.activeRoomCode ?: "—",
                    color = Ink,
                    fontFamily = GeistMono,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 27.sp,
                    letterSpacing = 2.sp,
                )
            }
            if (state.role == "Host") {
                SoftButton(
                    text = "Show QR",
                    onClick = { showSessionQr = true },
                    enabled = !state.activeRoomCode.isNullOrBlank(),
                )
            }
            SoftButton(text = "Copy", onClick = onCopyRoomCode)
        }

        if (state.role == "Host") {
            Panel {
                Text(
                    "DISCOVER MUSIC",
                    color = Quiet,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 1.4.sp,
                )
                OutlinedTextField(
                    value = state.catalogQuery,
                    onValueChange = onCatalogQueryChange,
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    label = { Text("Search by track or artist") },
                    placeholder = { Text("Try a genre, title or artist") },
                    enabled = !state.isUploading && !state.isSearchingCatalog,
                    trailingIcon = {
                        TextButton(
                            onClick = onUpload,
                            enabled = !state.isUploading,
                        ) {
                            Text("Upload", color = Cyan, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                        }
                    },
                )
                BrandButton(
                    text = if (state.isSearchingCatalog) "Searching…" else "Search music",
                    onClick = onSearchCatalog,
                    enabled = state.catalogQuery.trim().length >= 2 &&
                        !state.isSearchingCatalog && !state.isUploading,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "Internet Archive results only. Licence details are uploader-provided; check the source before sharing.",
                    color = Quiet,
                    fontSize = 10.sp,
                    lineHeight = 15.sp,
                )
                state.catalogTracks.forEach { catalogTrack ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(PanelRaised, RoundedCornerShape(12.dp))
                            .padding(paddingForText(12f, 2)),
                        verticalArrangement = Arrangement.spacedBy(ContentGap),
                    ) {
                        Text(
                            catalogTrack.title,
                            color = Ink,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            catalogTrack.artist,
                            color = Muted,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            "${catalogTrack.rights?.licenseName ?: "Licence unavailable"} · " +
                                if (catalogTrack.rights?.attributionRequired == true) "Attribution required" else "No attribution requirement recorded",
                            color = Quiet,
                            fontSize = 10.sp,
                        )
                        catalogTrack.rights?.attributionText?.let { attribution ->
                            Text(
                                attribution,
                                color = Quiet,
                                fontSize = 10.sp,
                                lineHeight = 14.sp,
                            )
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.End,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            TextButton(
                                onClick = { runCatching { uriHandler.openUri(catalogTrack.sourcePageUrl) } },
                            ) {
                                Text("Source")
                            }
                            TextButton(
                                onClick = { onAddCatalogTrack(catalogTrack.id) },
                                enabled = !state.isUploading && state.preparingCatalogTrackId == null,
                            ) {
                                Text(
                                    if (state.preparingCatalogTrackId == catalogTrack.id) "Preparing…"
                                    else "Add to room",
                                )
                            }
                        }
                    }
                }
                if (state.isSearchingCatalog) {
                    Text("Searching eligible audio items…", color = Muted, fontSize = 11.sp)
                } else if (state.catalogQuery.length >= 2 && state.catalogTracks.isEmpty()) {
                    Text("No eligible results yet. Search to load matching tracks.", color = Quiet, fontSize = 11.sp)
                }
            }
        }

        if (state.tracks.isNotEmpty()) {
            val active = state.tracks.firstOrNull { it.track.id == state.activeTrackId } ?: state.tracks.last()
            val isHost = state.role == "Host"
            Panel {
                if (isHost) {
                    BrandButton(
                        text = if (state.isPlaying) "Pause together" else "Play together",
                        onClick = if (state.isPlaying) onPause else onPlay,
                        enabled = if (state.isPlaying) true else state.activeTrackId != null &&
                            state.tracks.any {
                                it.track.id == state.activeTrackId &&
                                    it.localReady &&
                                    it.totalPeers > 0 &&
                                    it.readyPeers >= it.totalPeers
                            } &&
                            state.clockOffsetMs != null,
                        modifier = Modifier.fillMaxWidth(),
                    )
                } else {
                    Text(
                        text = if (state.isPlaying) "Playing together" else "Waiting for the Host to start",
                        color = Ink,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                Text("NOW PLAYING", color = Quiet, fontSize = 9.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.4.sp)
                Text(
                    active.track.name,
                    color = Ink,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                val readyLabel = when {
                    active.localReady && active.totalPeers > 0 -> "Ready on ${active.readyPeers}/${active.totalPeers} devices"
                    active.localReady -> "Ready on this device"
                    else -> active.status
                }
                Text(readyLabel, color = Muted, fontSize = 11.sp)

                val durationMs = state.playbackDurationMs.coerceAtLeast(1L)
                var draggingSeek by remember(state.activeTrackId) { mutableStateOf(false) }
                var seekValueMs by remember(state.activeTrackId) {
                    mutableStateOf(state.playbackPositionMs.toFloat())
                }
                if (state.playbackDurationMs > 0L) {
                    Slider(
                        value = if (draggingSeek) seekValueMs.coerceIn(0f, durationMs.toFloat())
                        else state.playbackPositionMs.toFloat().coerceIn(0f, durationMs.toFloat()),
                        onValueChange = {
                            draggingSeek = true
                            seekValueMs = it
                        },
                        onValueChangeFinished = {
                            draggingSeek = false
                            onSeekTo(seekValueMs.toLong())
                        },
                        enabled = isHost,
                        valueRange = 0f..durationMs.toFloat(),
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(formatPlaybackTime(state.playbackPositionMs), color = Quiet, fontSize = 10.sp)
                        Text(formatPlaybackTime(state.playbackDurationMs), color = Quiet, fontSize = 10.sp)
                    }
                } else {
                    Text(
                        "Preparing playback controls…",
                        color = Quiet,
                        fontSize = 10.sp,
                    )
                }
                if (isHost) {
                    val activeIndex = state.tracks.indexOfFirst { it.track.id == state.activeTrackId }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        SoftButton(
                            text = "|◀",
                            onClick = { onSkipTrack(-1) },
                            enabled = activeIndex > 0,
                            modifier = Modifier.weight(1f),
                            compact = true,
                            accessibilityLabel = "Previous track",
                        )
                        SoftButton(
                            text = "↶10",
                            onClick = { onSeekBy(-10L) },
                            enabled = state.activeTrackId != null,
                            modifier = Modifier.weight(1f),
                            compact = true,
                            accessibilityLabel = "Back 10 seconds",
                        )
                        SoftButton(
                            text = "10↷",
                            onClick = { onSeekBy(10L) },
                            enabled = state.activeTrackId != null,
                            modifier = Modifier.weight(1f),
                            compact = true,
                            accessibilityLabel = "Forward 10 seconds",
                        )
                        SoftButton(
                            text = "▶|",
                            onClick = { onSkipTrack(1) },
                            enabled = activeIndex >= 0 && activeIndex < state.tracks.lastIndex,
                            modifier = Modifier.weight(1f),
                            compact = true,
                            accessibilityLabel = "Next track",
                        )
                    }
                }
            }
            if (state.activeTrackId != null) {
                LocalTimingControls(
                    offsetMs = state.timingOffsetMs,
                    onOffsetChange = onTimingOffsetChange,
                )
            }
            Panel {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        "SESSION PLAYLIST",
                        modifier = Modifier.weight(1f),
                        color = Quiet,
                        fontSize = 9.sp,
                        fontWeight = FontWeight.SemiBold,
                        letterSpacing = 1.4.sp,
                    )
                    if (isHost && state.tracks.size > 1) {
                        SoftButton(
                            text = "Shuffle",
                            onClick = onShuffleTracks,
                            compact = true,
                            accessibilityLabel = "Shuffle session playlist",
                        )
                    }
                    if (isHost) {
                        SoftButton(
                            text = if (state.loopPlaylistEnabled) "Loop on" else "Loop",
                            onClick = { onLoopPlaylistChange(!state.loopPlaylistEnabled) },
                            compact = true,
                            accessibilityLabel = if (state.loopPlaylistEnabled) "Disable playlist loop" else "Enable playlist loop",
                        )
                    }
                }
                state.tracks.forEachIndexed { index, item ->
                    val selected = item.track.id == state.activeTrackId
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(if (selected) Color(0xFF1A2940) else Color.White.copy(alpha = .025f))
                            .clickable(enabled = isHost && !selected) {
                                onSelectTrack(item.track.id)
                            }
                            .padding(horizontal = 12.dp, vertical = paddingForText(12f, 2)),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(3.dp),
                        ) {
                            Text(
                                item.track.name,
                                color = if (selected) Ink else Muted,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                when {
                                    selected -> "Selected"
                                    item.localReady -> "Ready on this device"
                                    else -> item.status
                                },
                                color = if (selected) Color(0xFF91EAF6) else Quiet,
                                fontSize = 10.sp,
                            )
                        }
                        if (selected) {
                            Text("ACTIVE", color = Color(0xFF91EAF6), fontSize = 9.sp, fontWeight = FontWeight.Bold)
                        } else if (isHost) {
                            Text("SELECT", color = Quiet, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                        }
                        if (isHost) {
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                SoftButton(
                                    text = "↑",
                                    onClick = {
                                        val ids = state.tracks.map { it.track.id }.toMutableList()
                                        val previous = ids[index - 1]
                                        ids[index - 1] = ids[index]
                                        ids[index] = previous
                                        onReorderTracks(ids)
                                    },
                                    enabled = index > 0,
                                    compact = true,
                                    accessibilityLabel = "Move ${item.track.name} up",
                                )
                                SoftButton(
                                    text = "↓",
                                    onClick = {
                                        val ids = state.tracks.map { it.track.id }.toMutableList()
                                        val next = ids[index + 1]
                                        ids[index + 1] = ids[index]
                                        ids[index] = next
                                        onReorderTracks(ids)
                                    },
                                    enabled = index < state.tracks.lastIndex,
                                    compact = true,
                                    accessibilityLabel = "Move ${item.track.name} down",
                                )
                            }
                        }
                    }
                }
            }
        } else {
            Panel {
                Text(
                    if (state.role == "Host") "Add a song to start listening." else "Waiting for the Host to add a song.",
                    color = Muted,
                    fontSize = 13.sp,
                    lineHeight = 19.sp,
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.End,
        ) {
            DangerSoftButton(
                text = "Leave room",
                onClick = onLeave,
            )
        }

        if (showSessionQr) {
            state.activeRoomCode?.let { roomCode ->
                SessionQrDialog(roomCode = roomCode, onDismiss = { showSessionQr = false })
            }
        }
    }
}

@Composable
private fun SessionQrDialog(roomCode: String, onDismiss: () -> Unit) {
    val qrBitmap = remember(roomCode) { SessionQr.createBitmap(roomCode) }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = PanelColor,
        title = {
            Text("Join this session", color = Ink, fontWeight = FontWeight.SemiBold)
        },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Image(
                    bitmap = qrBitmap.asImageBitmap(),
                    contentDescription = "Session QR code for room $roomCode",
                    modifier = Modifier.size(216.dp),
                    contentScale = ContentScale.Fit,
                )
                Text(
                    "Scan with Sync In It on the joining device.",
                    color = Muted,
                    fontSize = 12.sp,
                )
                Text(
                    roomCode,
                    color = Ink,
                    fontFamily = GeistMono,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 17.sp,
                    letterSpacing = 2.sp,
                )
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("Done", color = Cyan)
            }
        },
    )
}

@Composable
private fun LocalTimingControls(
    offsetMs: Int,
    onOffsetChange: (Int) -> Unit,
) {
    var dragging by remember(offsetMs) { mutableStateOf(false) }
    var sliderValue by remember(offsetMs) { mutableStateOf(offsetMs.toFloat()) }

    Panel {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Text(
                    "LOCAL TIMING",
                    color = Quiet,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 1.4.sp,
                )
                Text(
                    "− advances · + delays this device",
                    color = Muted,
                    fontSize = 10.sp,
                )
            }
            Text(
                text = "${if (offsetMs > 0) "+" else ""}$offsetMs ms",
                color = Color(0xFF91EAF6),
                fontFamily = GeistMono,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
        Slider(
            value = if (dragging) sliderValue else offsetMs.toFloat(),
            onValueChange = {
                dragging = true
                sliderValue = it
            },
            onValueChangeFinished = {
                dragging = false
                onOffsetChange(sliderValue.roundToInt())
            },
            valueRange = -250f..250f,
            steps = 499,
            modifier = Modifier.fillMaxWidth(),
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            SoftButton(
                text = "−10 ms",
                onClick = { onOffsetChange((offsetMs - 10).coerceAtLeast(-250)) },
                modifier = Modifier.weight(1f),
            )
            SoftButton(
                text = "Reset",
                onClick = { onOffsetChange(0) },
                modifier = Modifier.weight(1f),
            )
            SoftButton(
                text = "+10 ms",
                onClick = { onOffsetChange((offsetMs + 10).coerceAtMost(250)) },
                modifier = Modifier.weight(1f),
            )
        }
    }
}

private fun formatPlaybackTime(milliseconds: Long): String {
    val totalSeconds = milliseconds.coerceAtLeast(0L) / 1000L
    val minutes = totalSeconds / 60L
    val seconds = totalSeconds % 60L
    return "%d:%02d".format(Locale.US, minutes, seconds)
}

@Composable
private fun Panel(content: @Composable ColumnScope.() -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        colors = CardDefaults.cardColors(containerColor = PanelColor),
        border = BorderStroke(1.dp, Line),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().padding(PanelPadding),
            verticalArrangement = Arrangement.spacedBy(ContentGap),
            content = content,
        )
    }
}

@Composable
private fun BrandButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(15.dp))
            .background(if (enabled) BrandBrush else Brush.linearGradient(listOf(PanelRaised, PanelRaised)))
            .clickable(enabled = enabled, onClick = onClick)
            .heightIn(min = 48.dp)
            .padding(horizontal = 18.dp, vertical = 13.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text,
            color = if (enabled) Color(0xFF080817) else Quiet,
            fontWeight = FontWeight.Bold,
            fontSize = 14.sp,
        )
    }
}

@Composable
private fun SoftButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    compact: Boolean = false,
    accessibilityLabel: String? = null,
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(Color.White.copy(alpha = .025f))
            .border(1.dp, Line, RoundedCornerShape(14.dp))
            .clickable(enabled = enabled, onClick = onClick)
            .semantics {
                if (accessibilityLabel != null) contentDescription = accessibilityLabel
            }
            .heightIn(min = if (compact) 40.dp else 44.dp)
            .padding(horizontal = if (compact) 8.dp else 15.dp, vertical = if (compact) 7.dp else 11.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text,
            color = if (enabled) Ink else Quiet,
            fontSize = if (compact) 14.sp else 12.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun DangerSoftButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(if (enabled) Color(0xFF251C22) else Color.White.copy(alpha = 0.025f))
            .border(1.dp, if (enabled) Color(0xFF523742) else Line, RoundedCornerShape(14.dp))
            .clickable(enabled = enabled, onClick = onClick)
            .heightIn(min = 44.dp)
            .padding(horizontal = 15.dp, vertical = 11.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text,
            color = if (enabled) Color(0xFFE59AA7) else Quiet,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun appFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedTextColor = Ink,
    unfocusedTextColor = Ink,
    cursorColor = Cyan,
    focusedBorderColor = Cyan.copy(alpha = .7f),
    unfocusedBorderColor = Line,
    focusedContainerColor = Color.White.copy(alpha = .025f),
    unfocusedContainerColor = Color.White.copy(alpha = .025f),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RoomChatSheet(
    messages: List<NativeChatMessage>,
    currentPeerId: String?,
    onDismiss: () -> Unit,
    onSend: (String) -> Boolean,
) {
    var draft by remember { mutableStateOf("") }
    val listState = rememberLazyListState()

    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) listState.animateScrollToItem(messages.lastIndex)
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        containerColor = PanelColor,
        contentColor = Ink,
        tonalElevation = 0.dp,
        dragHandle = {
            Box(
                Modifier.padding(top = 8.dp, bottom = 5.dp).size(width = 38.dp, height = 4.dp)
                    .clip(CircleShape).background(Color.White.copy(alpha = .22f)),
            )
        },
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().imePadding().padding(horizontal = 18.dp).padding(bottom = 18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("Room chat", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = Ink)
                    Text("Messages for everyone in this room", fontSize = 11.sp, color = Quiet)
                }
                TextButton(onClick = onDismiss) {
                    Text("Close", color = Muted)
                }
            }

            if (messages.isEmpty()) {
                Box(
                    modifier = Modifier.fillMaxWidth().height(164.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text("No messages yet", color = Ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        Text("Start the conversation.", color = Quiet, fontSize = 11.sp)
                    }
                }
            } else {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxWidth().heightIn(min = 160.dp, max = 360.dp),
                    verticalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    items(messages, key = { it.id }) { item ->
                        ChatMessageRow(item, mine = item.peerId.isNotBlank() && item.peerId == currentPeerId)
                    }
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.Bottom,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it.take(500) },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("Write a message…", color = Quiet) },
                    colors = appFieldColors(),
                    shape = RoundedCornerShape(14.dp),
                    maxLines = 3,
                )
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(13.dp))
                        .background(if (draft.isNotBlank()) BrandBrush else Brush.linearGradient(listOf(PanelRaised, PanelRaised)))
                        .clickable(enabled = draft.isNotBlank()) {
                            if (onSend(draft)) draft = ""
                        }
                        .heightIn(min = 48.dp)
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("Send", color = if (draft.isNotBlank()) Color(0xFF080817) else Quiet, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun ChatMessageRow(item: NativeChatMessage, mine: Boolean) {
    val alignment = if (mine) Alignment.End else Alignment.Start
    val bubbleColor = if (mine) Color(0xFF202A47) else PanelRaised
    val shape = if (mine) RoundedCornerShape(15.dp, 5.dp, 15.dp, 15.dp) else RoundedCornerShape(5.dp, 15.dp, 15.dp, 15.dp)

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = alignment,
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        if (!mine) {
            Text(item.username, color = Color(0xFF91EAF6), fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
        }
        Column(
            modifier = Modifier
                .wrapContentWidth()
                .widthIn(max = 280.dp)
                .clip(shape)
                .background(bubbleColor)
                .padding(horizontal = 13.dp, vertical = 11.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(item.message, color = Ink, fontSize = 13.sp, lineHeight = 18.sp)
            Text(
                DateFormat.getTimeInstance(DateFormat.SHORT, Locale.getDefault()).format(Date(item.sentAt)),
                color = Quiet,
                fontSize = 9.sp,
                modifier = Modifier.align(Alignment.End),
            )
        }
    }
}
