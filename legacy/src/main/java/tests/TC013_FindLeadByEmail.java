package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC013_FindLeadByEmail extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC013FindByEmail";
		testDescription = "Find a lead by email address";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC013";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void findLeadByEmail(String companyName, String firstName, String lastName, String emailPrefix) {
		String company = UniqueData.of(companyName);
		String first = UniqueData.of(firstName);
		String last = UniqueData.of(lastName);
		String email = UniqueData.email(emailPrefix);

		ViewLeadPage created = new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(company)
		.typeFirstName(first)
		.typeLastName(last)
		.typeEmail(email)
		.clickCreateLead();
		String leadId = created.getLeadId();

		created.clickLeadsTab()
		.clickFindLeadsLink()
		.clickEmailTab()
		.typeEmailAddress(email)
		.clickFindLeadsButton()
		.verifyFirstResultingLeadId(leadId)
		.clickFirstResultingLead()
		.verifyEmail(email)
		.clickDelete()
		.verifyTitle();
	}

}
