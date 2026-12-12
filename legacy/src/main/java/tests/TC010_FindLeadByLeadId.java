package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC010_FindLeadByLeadId extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC010FindByLeadId";
		testDescription = "Find a lead by its lead id";
		category = "smoke";
		authors = "Babu";
		dataSheetName = "TC010";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void findLeadByLeadId(String companyName, String firstName, String lastName) {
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
		.verifyTitle()
		.typeLeadId(leadId)
		.clickFindLeadsButton()
		.verifyFirstResultingLeadId(leadId)
		.verifyFirstResultingFirstName(first)
		.clickFirstResultingLead()
		.clickDelete()
		.verifyTitle();
	}

}
