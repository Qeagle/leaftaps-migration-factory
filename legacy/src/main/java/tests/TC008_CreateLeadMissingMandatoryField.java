package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import utils.UniqueData;

public class TC008_CreateLeadMissingMandatoryField extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC008CreateLeadMissingField";
		testDescription = "Create a lead with a mandatory field left empty and verify the validation error";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC008";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void createLeadWithMissingMandatoryField(String companyName, String firstName, String lastName, String expectedError) {
		new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(companyName)
		.typeFirstName(firstName)
		.typeLastName(lastName)
		.clickCreateLeadExpectingError()
		.verifyErrorMessage(expectedError);
	}

}
