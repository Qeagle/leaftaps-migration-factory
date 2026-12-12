package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC007_CreateLeadAllFields extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC007CreateLeadAllFields";
		testDescription = "Create a lead filling every optional field and verify them on the view page";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC007";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void createLeadWithAllFields(String companyName, String firstName, String lastName, String department,
			String annualRevenue, String employees, String description, String emailPrefix, String areaCode,
			String source, String campaign, String industry, String ownership) {
		String company = UniqueData.of(companyName);
		String first = UniqueData.of(firstName);
		String last = UniqueData.of(lastName);
		String email = UniqueData.email(emailPrefix);
		String phone = UniqueData.phone();
		// the view page shows the revenue as currency, for example $120,000.00
		String revenueShown = "$" + String.format(java.util.Locale.US, "%,.2f", Double.parseDouble(annualRevenue));

		ViewLeadPage view = new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(company)
		.typeFirstName(first)
		.typeLastName(last)
		.typeDepartment(department)
		.typeAnnualRevenue(annualRevenue)
		.typeNumberOfEmployees(employees)
		.typeDescription(description)
		.typeEmail(email)
		.typePhoneAreaCode(areaCode)
		.typePhoneNumber(phone)
		.selectSource(source)
		.selectMarketingCampaign(campaign)
		.selectIndustry(industry)
		.selectOwnership(ownership)
		.clickCreateLead();

		view.verifyTitle()
		.verifyCompanyName(company)
		.verifyFirstName(first)
		.verifyLastName(last)
		.verifyDepartment(department)
		.verifyAnnualRevenue(revenueShown)
		.verifyNumberOfEmployees(employees)
		.verifyDescription(description)
		.verifySource(source)
		.verifyMarketingCampaign(campaign)
		.verifyIndustry(industry)
		.verifyOwnership(ownership)
		.verifyEmail(email)
		.verifyPhoneNumber(phone);

		view.clickDelete().verifyTitle();
	}

}
