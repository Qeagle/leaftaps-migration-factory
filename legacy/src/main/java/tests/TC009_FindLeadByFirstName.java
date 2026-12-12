package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC009_FindLeadByFirstName extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC009FindByFirstName";
		testDescription = "Find a lead by first name";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC009";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void findLeadByFirstName(String companyName, String firstName, String lastName) {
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

		created.clickLeadsTab()
		.clickFindLeadsLink()
		.typeFirstName(first)
		.clickFindLeadsButton()
		.verifyFirstResultingFirstName(first)
		.verifyFirstResultingLeadId(leadId)
		.clickFirstResultingLead()
		.clickDelete()
		.verifyTitle();
	}

}
