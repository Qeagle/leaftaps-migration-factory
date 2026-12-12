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

public class ViewLeadPage extends TestNgHooks{
	
	
	@When("Verify the Page Title")
	public ViewLeadPage verifyTitle() {
		verifyExactTitle(getProperties().getProperty("view_title"));
		return this;
	}

	// The company span renders as "<company> (<lead id>)"
	@When("Verify the company name is (.*)$")
	public ViewLeadPage verifyCompanyName(String companyName) {
		verifyPartialText(getDriver().findElement(By.id("viewLead_companyName_sp")), companyName);
		return this;
	}

	@When("Verify the first name is (.*)$")
	public ViewLeadPage verifyFirstName(String firstName) {
		verifyExactText(getDriver().findElement(By.id("viewLead_firstName_sp")), firstName);
		return this;
	}

	@When("Verify the last name is (.*)$")
	public ViewLeadPage verifyLastName(String lastName) {
		verifyExactText(getDriver().findElement(By.id("viewLead_lastName_sp")), lastName);
		return this;
	}

	@When("Verify the status is (.*)$")
	public ViewLeadPage verifyStatus(String status) {
		verifyExactText(getDriver().findElement(By.id("viewLead_statusId_sp")), status);
		return this;
	}

	@When("Verify the department is (.*)$")
	public ViewLeadPage verifyDepartment(String department) {
		verifyExactText(getDriver().findElement(By.id("viewLead_departmentName_sp")), department);
		return this;
	}

	@When("Verify the annual revenue is (.*)$")
	public ViewLeadPage verifyAnnualRevenue(String annualRevenue) {
		verifyExactText(getDriver().findElement(By.id("viewLead_annualRevenue_sp")), annualRevenue);
		return this;
	}

	@When("Verify the number of employees is (.*)$")
	public ViewLeadPage verifyNumberOfEmployees(String employees) {
		verifyExactText(getDriver().findElement(By.id("viewLead_numberEmployees_sp")), employees);
		return this;
	}

	@When("Verify the description is (.*)$")
	public ViewLeadPage verifyDescription(String description) {
		verifyExactText(getDriver().findElement(By.id("viewLead_description_sp")), description);
		return this;
	}

	@When("Verify the source is (.*)$")
	public ViewLeadPage verifySource(String source) {
		verifyExactText(getDriver().findElement(By.id("viewLead_dataSources_sp")), source);
		return this;
	}

	@When("Verify the marketing campaign is (.*)$")
	public ViewLeadPage verifyMarketingCampaign(String campaign) {
		verifyExactText(getDriver().findElement(By.id("viewLead_marketingCampaigns_sp")), campaign);
		return this;
	}

	@When("Verify the industry is (.*)$")
	public ViewLeadPage verifyIndustry(String industry) {
		verifyExactText(getDriver().findElement(By.id("viewLead_industryEnumId_sp")), industry);
		return this;
	}

	@When("Verify the ownership is (.*)$")
	public ViewLeadPage verifyOwnership(String ownership) {
		verifyExactText(getDriver().findElement(By.id("viewLead_ownershipEnumId_sp")), ownership);
		return this;
	}

	// The primary email is rendered as a mailto-style link whose text is the address
	@When("Verify the email is (.*)$")
	public ViewLeadPage verifyEmail(String email) {
		verifyDisplayed(getDriver().findElement(By.linkText(email)));
		return this;
	}

	@When("Verify the phone number is (.*)$")
	public ViewLeadPage verifyPhoneNumber(String phoneNumber) {
		verifyPartialText(getDriver().findElement(By.xpath("//div[contains(@class,'tabletext') and contains(.,'"+phoneNumber+"')]")), phoneNumber);
		return this;
	}

	// Returns the numeric lead id shown in brackets after the company name
	public String getLeadId() {
		String text = getText(getDriver().findElement(By.id("viewLead_companyName_sp")));
		return text.substring(text.lastIndexOf("(") + 1, text.lastIndexOf(")"));
	}

	@When("Click Leads Tab in View Lead Page")
	public MyLeadsPage clickLeadsTab() {
		click(getDriver().findElement(By.linkText(getProperties().getProperty("home_leads"))));
		return new MyLeadsPage();
	}

	@When("Click Edit in View Lead Page")
	public EditLeadPage clickEdit() {
		click(getDriver().findElement(By.linkText(getProperties().getProperty("view_edit"))));
		return new EditLeadPage();
	}

	@When("Click Duplicate Lead in View Lead Page")
	public DuplicateLeadPage clickDuplicateLead() {
		click(getDriver().findElement(By.linkText(getProperties().getProperty("view_duplicate"))));
		return new DuplicateLeadPage();
	}

	@When("Click Delete in View Lead Page")
	public MyLeadsPage clickDelete() {
		click(getDriver().findElement(By.linkText(getProperties().getProperty("view_delete"))));
		return new MyLeadsPage();
	}

}
