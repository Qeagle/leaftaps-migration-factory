package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC011_FindLeadByCompany extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC011FindByCompany";
		testDescription = "Find a lead by company name";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC011";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void findLeadByCompany(String companyName, String firstName, String lastName) {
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
		.typeCompanyName(company)
		.clickFindLeadsButton()
		.verifyFirstResultingCompanyName(company)
		.verifyFirstResultingLeadId(leadId)
		.clickFirstResultingLead()
		.clickDelete()
		.verifyTitle();
	}

}
