package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC015_EditLeadMultipleFields extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC015EditMultipleFields";
		testDescription = "Edit company, first name, department and description of a lead";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC015";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void editLeadMultipleFields(String companyName, String firstName, String lastName, String newCompanyName,
			String newFirstName, String newDepartment, String newDescription) {
		String company = UniqueData.of(companyName);
		String first = UniqueData.of(firstName);
		String last = UniqueData.of(lastName);
		String newCompany = UniqueData.of(newCompanyName);
		String newFirst = UniqueData.of(newFirstName);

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
		.typeFirstName(newFirst)
		.typeDepartment(newDepartment)
		.typeDescription(newDescription)
		.clickUpdate()
		.verifyTitle()
		.verifyCompanyName(newCompany + " (" + leadId + ")")
		.verifyFirstName(newFirst)
		.verifyLastName(last)
		.verifyDepartment(newDepartment)
		.verifyDescription(newDescription)
		.clickDelete()
		.verifyTitle();
	}

}
