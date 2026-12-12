package pages;

import org.openqa.selenium.By;

import hooks.TestNgHooks;
import io.cucumber.java.en.When;

public class DuplicateLeadPage extends TestNgHooks{

	@When("Verify the Duplicate Lead Page Title")
	public DuplicateLeadPage verifyTitle() {
		verifyExactTitle(getProperties().getProperty("duplicate_title"));
		return this;
	}

	// The duplicate form is the create form pre-filled with the source lead
	@When("Verify the pre-filled company name is (.*)$")
	public DuplicateLeadPage verifyCompanyName(String companyName) {
		verifyExactAttribute(getDriver().findElement(By.id("createLeadForm_companyName")), "value", companyName);
		return this;
	}

	@When("Verify the pre-filled first name is (.*)$")
	public DuplicateLeadPage verifyFirstName(String firstName) {
		verifyExactAttribute(getDriver().findElement(By.id("createLeadForm_firstName")), "value", firstName);
		return this;
	}

	@When("Verify the pre-filled last name is (.*)$")
	public DuplicateLeadPage verifyLastName(String lastName) {
		verifyExactAttribute(getDriver().findElement(By.id("createLeadForm_lastName")), "value", lastName);
		return this;
	}

	@When("Click Create Lead button in Duplicate Lead Page")
	public ViewLeadPage clickCreateLead() {
		click(getDriver().findElement(By.className("smallSubmit")));
		return new ViewLeadPage();
	}

}
