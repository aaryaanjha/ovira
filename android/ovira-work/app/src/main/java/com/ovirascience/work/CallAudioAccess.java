package com.ovirascience.work;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;

/**
 * Does nothing by itself. Android lets an ordinary app hear the microphone during a call only when
 * it has an accessibility service switched on. This one asks for no events and cannot read the
 * screen. It is switched on once, while the phone is set up (see README).
 */
public final class CallAudioAccess extends AccessibilityService {
    @Override public void onAccessibilityEvent(AccessibilityEvent event) {}
    @Override public void onInterrupt() {}
}
