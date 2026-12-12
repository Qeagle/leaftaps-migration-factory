package pages;

import org.openqa.selenium.By;

import hooks.TestNgHooks;
import io.cucumber.java.en.When;

public class MergeLeadsPage extends TestNgHooks{

	@When("Verify the Merge Leads Page Title")
	public MergeLeadsPage verifyTitle() {
		verifyExactTitle(getProperties().getProperty("merge_title"));
		return this;
	}

	// The lookup icons open a second browser window with the lead finder
	@When("Click From Lead lookup in Merge Leads Page")
	public LookupLeadsPage clickFromLeadLookup() {
		click(getDriver().findElement(By.xpath("(//img[@alt='Lookup'])[1]/parent::a")));
		switchToWindow(1);
		return new LookupLeadsPage();
	}

	@When("Click To Lead lookup in Merge Leads Page")
	public LookupLeadsPage clickToLeadLookup() {
		click(getDriver().findElement(By.xpath("(//img[@alt='Lookup'])[2]/parent::a")));
		switchToWindow(1);
		return new LookupLeadsPage();
	}

	@When("Verify the From Lead id is (.*)$")
	public MergeLeadsPage verifyFromLeadId(String leadId) {
		verifyExactAttribute(getDriver().findElement(By.name("partyIdFrom")), "value", leadId);
		return this;
	}

	@When("Verify the To Lead id is (.*)$")
	public MergeLeadsPage verifyToLeadId(String leadId) {
		verifyExactAttribute(getDriver().findElement(By.name("partyIdTo")), "value", leadId);
		return this;
	}

	// Lands on the view page of the surviving (To) lead
	@When("Click Merge button in Merge Leads Page")
	public ViewLeadPage clickMerge() {
		click(getDriver().findElement(By.linkText(getProperties().getProperty("merge_button"))));
		return new ViewLeadPage();
	}

}
