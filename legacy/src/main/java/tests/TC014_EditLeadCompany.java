package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC014_EditLeadCompany extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC014EditCompany";
		testDescription = "Edit the company name of a lead";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC014";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void editLeadCompany(String companyName, String firstName, String lastName, String newCompanyName) {
		String company = UniqueData.of(companyName);
		String first = UniqueData.of(firstName);
		String last = UniqueData.of(lastName);
		String newCompany = UniqueData.of(newCompanyName);

		ViewLeadPage created = new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(company)
		.typeFirstName(first)
		.typeLastName(last)
		.clickCreateLead();
		String leadId = created.getLeadId();

		created.clickEdit()
		.typeCompanyName(newCompany)
		.clickUpdate()
		.verifyTitle()
		.verifyCompanyName(newCompany + " (" + leadId + ")")
		.verifyFirstName(first)
		.verifyLastName(last)
		.clickDelete()
		.verifyTitle();
	}

}
