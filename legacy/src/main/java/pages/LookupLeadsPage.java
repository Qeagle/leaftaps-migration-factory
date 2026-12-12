package pages;

import org.openqa.selenium.By;

import hooks.TestNgHooks;
import io.cucumber.java.en.When;

// The lead finder that opens as a popup window from the Merge Leads page
public class LookupLeadsPage extends TestNgHooks{

	@When("Type lead id in Lookup Leads Page as (.*)$")
	public LookupLeadsPage typeLeadId(String leadId) {
		type(getDriver().findElement(By.xpath("//input[@name='id']")), leadId);
		return this;
	}

	@When("Click Find Leads button in Lookup Leads Page")
	public LookupLeadsPage clickFindLeadsButton() {
		click(getDriver().findElement(By.xpath("//button[text()='Find Leads']")));
		return this;
	}

	// Picking a result closes the popup, so control goes back to the first window.
	// No screenshot after this click: the window it would capture no longer exists.
	@When("Click the first resulting lead in Lookup Leads Page")
	public MergeLeadsPage clickFirstResultingLead() {
		clickWithNoSnap(getDriver().findElement(By.xpath("(//div[contains(@class,'x-grid3-col-partyId')]/a)[1]")));
		switchToWindow(0);
		return new MergeLeadsPage();
	}

}
