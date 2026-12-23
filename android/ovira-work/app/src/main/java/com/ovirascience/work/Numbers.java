package com.ovirascience.work;

import java.util.Arrays;
import java.util.Collection;
import java.util.List;

/** Rules for which numbers this phone may ring or be rung by. */
final class Numbers {
    /** India: all services, police, fire, ambulance (two numbers), women's, children's and women in distress lines. */
    static final List<String> EMERGENCY = Arrays.asList("112", "100", "101", "102", "108", "1091", "1098", "181");

    private Numbers() {}

    static String digits(String number) {
        return number == null ? "" : number.replaceAll("[^0-9]", "");
    }

    /** The last ten digits, so +91 80..., 080... and 80... all match. */
    static String key(String number) {
        String digits = digits(number);
        return digits.length() > 10 ? digits.substring(digits.length() - 10) : digits;
    }

    static boolean isEmergency(String number) {
        return EMERGENCY.contains(digits(number));
    }

    static boolean mayRing(String number, Collection<String> allowed) {
        String key = key(number);
        return key.length() == 10 && allowed.contains(key);
    }
}
