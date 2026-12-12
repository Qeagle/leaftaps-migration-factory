package tests;

import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;

// Synthetic fixture test: no assertion, a call that does not exist, not part of any suite.
public class TC901_NoAssert extends TestNgHooks {

	@Test
	public void noAssert() {
		new HomePage()
			.clickCRMSFA()
			.doesNotExist("x");
	}
}
