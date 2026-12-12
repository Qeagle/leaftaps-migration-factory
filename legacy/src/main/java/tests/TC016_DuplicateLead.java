package tests;

import org.testng.Assert;
import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC016_DuplicateLead extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC016DuplicateLead";
		testDescription = "Duplicate a lead and verify the copy gets its own lead id";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC016";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void duplicateLead(String companyName, String firstName, String lastName) {
		String company = UniqueData.of(companyName);
		String first = UniqueData.of(firstName);
		String last = UniqueData.of(lastName);

		ViewLeadPage original = new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(company)
		.typeFirstName(first)
		.typeLastName(last)
		.clickCreateLead();
		String originalId = original.getLeadId();

		ViewLeadPage copy = original.clickDuplicateLead()
		.verifyTitle()
		.verifyCompanyName(company)
		.verifyFirstName(first)
		.verifyLastName(last)
		.clickCreateLead();
		String copyId = copy.getLeadId();

		copy.verifyTitle()
		.verifyCompanyName(company)
		.verifyFirstName(first)
		.verifyLastName(last);
		Assert.assertNotEquals(copyId, originalId, "The duplicate must get a new lead id");

		// delete the copy, then the original
		copy.clickDelete()
		.clickFindLeadsLink()
		.typeLeadId(originalId)
		.clickFindLeadsButton()
		.clickFirstResultingLead()
		.clickDelete()
		.verifyTitle();
	}

}
