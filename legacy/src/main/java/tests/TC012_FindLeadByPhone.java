package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC012_FindLeadByPhone extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC012FindByPhone";
		testDescription = "Find a lead by phone number";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC012";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void findLeadByPhone(String companyName, String firstName, String lastName, String areaCode) {
		String company = UniqueData.of(companyName);
		String first = UniqueData.of(firstName);
		String last = UniqueData.of(lastName);
		String phone = UniqueData.phone();

		ViewLeadPage created = new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(company)
		.typeFirstName(first)
		.typeLastName(last)
		.typePhoneAreaCode(areaCode)
		.typePhoneNumber(phone)
		.clickCreateLead();
		String leadId = created.getLeadId();

		created.clickLeadsTab()
		.clickFindLeadsLink()
		.clickPhoneTab()
		.typePhoneNumber(phone)
		.clickFindLeadsButton()
		.verifyFirstResultingLeadId(leadId)
		.clickFirstResultingLead()
		.verifyPhoneNumber(phone)
		.clickDelete()
		.verifyTitle();
	}

}
