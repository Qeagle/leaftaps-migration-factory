package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import utils.UniqueData;

public class TC006_CreateLeadMandatoryFields extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC006CreateLeadMandatory";
		testDescription = "Create a lead with only the mandatory fields";
		category = "smoke";
		authors = "Babu";
		dataSheetName = "TC006";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void createLeadWithMandatoryFields(String companyName, String firstName, String lastName) {
		String company = UniqueData.of(companyName);
		String first = UniqueData.of(firstName);
		String last = UniqueData.of(lastName);

		new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(company)
		.typeFirstName(first)
		.typeLastName(last)
		.clickCreateLead()
		.verifyTitle()
		.verifyCompanyName(company)
		.verifyFirstName(first)
		.verifyLastName(last)
		.verifyStatus("Assigned")
		.clickDelete()
		.verifyTitle();
	}

}
