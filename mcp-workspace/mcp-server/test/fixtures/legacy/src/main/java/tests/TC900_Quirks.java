package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.QuirkPage;

// Synthetic fixture test: window switch, sleep, stale handling, alert, dropdown, fragile xpath.
public class TC900_Quirks extends TestNgHooks {

	@BeforeTest
	public void setData() {
		testCaseName = "TC900Quirks";
		dataSheetName = "TC002";
	}

	@Test(dataProvider = "fetchData")
	public void quirks(String lang, String user, String password, String company, String first, String last, String extra) throws Exception {
		new HomePage().clickCRMSFA();
		QuirkPage quirk = new QuirkPage();
		quirk.openMerge()
			.pickStatus("Active")
			.retryClick()
			.typeUnsafe(first)
			.verifyBanner("Saved");
		Thread.sleep(500);
	}
}
