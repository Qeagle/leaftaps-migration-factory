package utils;

import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * LeafTaps is a shared public instance, so every value a test creates or searches for
 * must be unique. The data sheet carries a readable prefix (for example "lg-co") and the
 * test appends a suffix with this helper.
 */
public class UniqueData {

	private static final AtomicInteger counter = new AtomicInteger();

	// prefix + "-" + time-based suffix, safe for parallel classes in the same JVM
	public static String of(String prefix) {
		return prefix + "-" + Long.toString(System.currentTimeMillis(), 36) + Integer.toString(counter.incrementAndGet(), 36);
	}

	// seven digit phone number (the area code is typed separately)
	public static String phone() {
		return String.valueOf(ThreadLocalRandom.current().nextInt(1000000, 10000000));
	}

	public static String email(String prefix) {
		return of(prefix).toLowerCase() + "@example.com";
	}
}
