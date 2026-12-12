package pages;

import org.openqa.selenium.By;
import org.openqa.selenium.WebElement;
import org.openqa.selenium.chrome.ChromeDriver;
import org.openqa.selenium.support.CacheLookup;
import org.openqa.selenium.support.FindBy;
import org.openqa.selenium.support.How;

import com.aventstack.extentreports.ExtentTest;

import hooks.TestNgHooks;
import io.cucumber.java.en.When;

public class CreateLeadPage extends TestNgHooks{
	

	@When("Type company name in Create Lead Page as (.*)$")
	public CreateLeadPage typeCompanyName(String companyName) {
		type(getDriver().findElement(By.id("createLeadForm_companyName")),companyName);
		return this;
	}

	@When("Type first name in Create Lead Page as (.*)$")
	public CreateLeadPage typeFirstName(String firstName) {
		type(getDriver().findElement(By.id("createLeadForm_firstName")),firstName);
		return this;
	}
	
	@When("Type last name in Create Lead Page as (.*)$")
	public CreateLeadPage typeLastName(String lastName) {
		type(getDriver().findElement(By.id("createLeadForm_lastName")),lastName.trim());
		return this;
	}
	
	@When("Type department in Create Lead Page as (.*)$")
	public CreateLeadPage typeDepartment(String department) {
		type(getDriver().findElement(By.id("createLeadForm_departmentName")),department);
		return this;
	}

	@When("Type annual revenue in Create Lead Page as (.*)$")
	public CreateLeadPage typeAnnualRevenue(String annualRevenue) {
		type(getDriver().findElement(By.id("createLeadForm_annualRevenue")),annualRevenue);
		return this;
	}

	@When("Type number of employees in Create Lead Page as (.*)$")
	public CreateLeadPage typeNumberOfEmployees(String employees) {
		type(getDriver().findElement(By.id("createLeadForm_numberEmployees")),employees);
		return this;
	}

	@When("Type description in Create Lead Page as (.*)$")
	public CreateLeadPage typeDescription(String description) {
		type(getDriver().findElement(By.id("createLeadForm_description")),description);
		return this;
	}

	@When("Type phone area code in Create Lead Page as (.*)$")
	public CreateLeadPage typePhoneAreaCode(String areaCode) {
		type(getDriver().findElement(By.id("createLeadForm_primaryPhoneAreaCode")),areaCode);
		return this;
	}

	@When("Type phone number in Create Lead Page as (.*)$")
	public CreateLeadPage typePhoneNumber(String phoneNumber) {
		type(getDriver().findElement(By.id("createLeadForm_primaryPhoneNumber")),phoneNumber);
		return this;
	}

	@When("Type email in Create Lead Page as (.*)$")
	public CreateLeadPage typeEmail(String email) {
		type(getDriver().findElement(By.id("createLeadForm_primaryEmail")),email);
		return this;
	}

	@When("Select source in Create Lead Page as (.*)$")
	public CreateLeadPage selectSource(String source) {
		selectDropDownUsingVisibleText(getDriver().findElement(By.id("createLeadForm_dataSourceId")),source);
		return this;
	}

	@When("Select marketing campaign in Create Lead Page as (.*)$")
	public CreateLeadPage selectMarketingCampaign(String campaign) {
		selectDropDownUsingVisibleText(getDriver().findElement(By.id("createLeadForm_marketingCampaignId")),campaign);
		return this;
	}

	@When("Select industry in Create Lead Page as (.*)$")
	public CreateLeadPage selectIndustry(String industry) {
		selectDropDownUsingVisibleText(getDriver().findElement(By.id("createLeadForm_industryEnumId")),industry);
		return this;
	}

	@When("Select ownership in Create Lead Page as (.*)$")
	public CreateLeadPage selectOwnership(String ownership) {
		selectDropDownUsingVisibleText(getDriver().findElement(By.id("createLeadForm_ownershipEnumId")),ownership);
		return this;
	}

	@When("Click Create Lead button in Create Lead Page")
	public ViewLeadPage clickCreateLead() {
		click(getDriver().findElement(By.className("smallSubmit")));
		return new ViewLeadPage();
	}

	// Negative path: the form is rejected and the same page is shown again
	@When("Click Create Lead button expecting a validation error")
	public CreateLeadPage clickCreateLeadExpectingError() {
		click(getDriver().findElement(By.className("smallSubmit")));
		return this;
	}

	@When("Verify the error message contains (.*)$")
	public CreateLeadPage verifyErrorMessage(String expectedText) {
		verifyPartialText(getDriver().findElement(By.className("errorMessage")), expectedText);
		return this;
	}
}
