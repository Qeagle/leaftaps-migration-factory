package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC017_DeleteLead extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC017DeleteLead";
		testDescription = "Delete a lead and verify it can no longer be found";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC017";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void deleteLead(String companyName, String firstName, String lastName) {
		String company = UniqueData.of(companyName);
		String first = UniqueData.of(firstName);
		String last = UniqueData.of(lastName);

		ViewLeadPage created = new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(company)
		.typeFirstName(first)
		.typeLastName(last)
		.clickCreateLead();
		String leadId = created.getLeadId();

		created.clickDelete()
		.verifyTitle()
		.clickFindLeadsLink()
		.typeLeadId(leadId)
		.clickFindLeadsButton()
		.verifyNoRecords();
	}

}
