package tests;

import org.testng.annotations.BeforeTest;
import org.testng.annotations.Test;

import hooks.TestNgHooks;
import pages.HomePage;
import pages.MergeLeadsPage;
import pages.ViewLeadPage;
import utils.UniqueData;

public class TC018_MergeLeads extends TestNgHooks{

	@BeforeTest
	public void setData() {
		testCaseName = "TC018MergeLeads";
		testDescription = "Merge two leads and verify only the target lead remains";
		category = "regression";
		authors = "Babu";
		dataSheetName = "TC018";
		nodes = "Leads";
	}

	@Test(dataProvider="fetchData")
	public void mergeLeads(String fromCompany, String fromFirstName, String fromLastName,
			String toCompany, String toFirstName, String toLastName) {
		String fromCo = UniqueData.of(fromCompany);
		String toCo = UniqueData.of(toCompany);

		ViewLeadPage fromLead = new HomePage()
		.clickCRMSFA()
		.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(fromCo)
		.typeFirstName(UniqueData.of(fromFirstName))
		.typeLastName(UniqueData.of(fromLastName))
		.clickCreateLead();
		String fromId = fromLead.getLeadId();

		ViewLeadPage toLead = fromLead.clickLeadsTab()
		.clickCreateLeadLink()
		.typeCompanyName(toCo)
		.typeFirstName(UniqueData.of(toFirstName))
		.typeLastName(UniqueData.of(toLastName))
		.clickCreateLead();
		String toId = toLead.getLeadId();

		MergeLeadsPage merge = toLead.clickLeadsTab().clickMergeLeadsLink().verifyTitle();

		merge.clickFromLeadLookup()
		.typeLeadId(fromId)
		.clickFindLeadsButton()
		.clickFirstResultingLead()
		.verifyFromLeadId(fromId);

		merge.clickToLeadLookup()
		.typeLeadId(toId)
		.clickFindLeadsButton()
		.clickFirstResultingLead()
		.verifyToLeadId(toId);

		// the merge lands on the surviving (To) lead, the From lead is gone
		merge.clickMerge()
		.verifyTitle()
		.verifyCompanyName(toCo + " (" + toId + ")")
		.clickLeadsTab()
		.clickFindLeadsLink()
		.typeLeadId(fromId)
		.clickFindLeadsButton()
		.verifyNoRecords();

		// clean up the surviving lead
		new pages.FindLeadsPage()
		.typeLeadId(toId)
		.clickFindLeadsButton()
		.clickFirstResultingLead()
		.clickDelete()
		.verifyTitle();
	}

}
