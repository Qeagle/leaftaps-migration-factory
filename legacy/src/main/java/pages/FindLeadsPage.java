package pages;

import org.openqa.selenium.By;

import hooks.TestNgHooks;
import io.cucumber.java.en.When;

public class FindLeadsPage extends TestNgHooks{

	@When("Verify the Find Leads Page Title")
	public FindLeadsPage verifyTitle() {
		verifyExactTitle(getProperties().getProperty("find_title"));
		return this;
	}

	@When("Type lead id in Find Leads Page as (.*)$")
	public FindLeadsPage typeLeadId(String leadId) {
		type(getDriver().findElement(By.xpath("//input[@name='id']")), leadId);
		return this;
	}

	@When("Type first name in Find Leads Page as (.*)$")
	public FindLeadsPage typeFirstName(String firstName) {
		type(getDriver().findElement(By.xpath("(//input[@name='firstName'])[3]")), firstName);
		return this;
	}

	@When("Type last name in Find Leads Page as (.*)$")
	public FindLeadsPage typeLastName(String lastName) {
		type(getDriver().findElement(By.xpath("(//input[@name='lastName'])[3]")), lastName);
		return this;
	}

	@When("Type company name in Find Leads Page as (.*)$")
	public FindLeadsPage typeCompanyName(String companyName) {
		type(getDriver().findElement(By.xpath("(//input[@name='companyName'])[2]")), companyName);
		return this;
	}

	@When("Click Phone tab in Find Leads Page")
	public FindLeadsPage clickPhoneTab() {
		click(getDriver().findElement(By.xpath("//span[text()='Phone']")));
		return this;
	}

	@When("Type phone number in Find Leads Page as (.*)$")
	public FindLeadsPage typePhoneNumber(String phoneNumber) {
		type(getDriver().findElement(By.xpath("//input[@name='phoneNumber']")), phoneNumber);
		return this;
	}

	@When("Click Email tab in Find Leads Page")
	public FindLeadsPage clickEmailTab() {
		click(getDriver().findElement(By.xpath("//span[text()='Email']")));
		return this;
	}

	@When("Type email address in Find Leads Page as (.*)$")
	public FindLeadsPage typeEmailAddress(String email) {
		type(getDriver().findElement(By.xpath("//input[@name='emailAddress']")), email);
		return this;
	}

	@When("Click Find Leads button in Find Leads Page")
	public FindLeadsPage clickFindLeadsButton() {
		click(getDriver().findElement(By.xpath("//button[text()='Find Leads']")));
		return this;
	}

	// The result grid is filled by an ajax call, the implicit wait covers it
	@When("Verify the first resulting lead id is (.*)$")
	public FindLeadsPage verifyFirstResultingLeadId(String leadId) {
		verifyExactText(getDriver().findElement(By.xpath("(//div[contains(@class,'x-grid3-col-partyId')]/a)[1]")), leadId);
		return this;
	}

	@When("Verify the first resulting first name is (.*)$")
	public FindLeadsPage verifyFirstResultingFirstName(String firstName) {
		verifyExactText(getDriver().findElement(By.xpath("(//div[contains(@class,'x-grid3-col-firstName')]/a)[1]")), firstName);
		return this;
	}

	@When("Verify the first resulting company name is (.*)$")
	public FindLeadsPage verifyFirstResultingCompanyName(String companyName) {
		verifyExactText(getDriver().findElement(By.xpath("(//div[contains(@class,'x-grid3-col-companyName')])[1]")), companyName);
		return this;
	}

	@When("Verify no records are displayed")
	public FindLeadsPage verifyNoRecords() {
		String message = getProperties().getProperty("find_norecords");
		verifyExactText(getDriver().findElement(By.xpath("//div[text()='"+message+"']")), message);
		return this;
	}

	@When("Click the first resulting lead")
	public ViewLeadPage clickFirstResultingLead() {
		click(getDriver().findElement(By.xpath("(//div[contains(@class,'x-grid3-col-partyId')]/a)[1]")));
		return new ViewLeadPage();
	}

}
