package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC019_ViewLeadFields extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC019ViewLeadFields";
		testDescription = "Verify the view lead page title and the field values of a new lead";
		category = "smoke";
		authors = "Babu";
		dataSheetName = "TC019";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void viewLeadFields(String companyName, String firstName, String lastName, String department, String description) {
		String company = UniqueData.of(companyName);
		String first = UniqueData.of(firstName);
		String last = UniqueData.of(lastName);

		ViewLeadPage view = new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(company)
		.typeFirstName(first)
		.typeLastName(last)
		.typeDepartment(department)
		.typeDescription(description)
		.clickCreateLead();

		view.verifyTitle()
		.verifyCompanyName(company + " (" + view.getLeadId() + ")")
		.verifyFirstName(first)
		.verifyLastName(last)
		.verifyStatus("Assigned")
		.verifyDepartment(department)
		.verifyDescription(description)
		.clickDelete()
		.verifyTitle();
	}

}
