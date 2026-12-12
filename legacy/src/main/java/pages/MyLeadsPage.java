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

public class MyLeadsPage extends TestNgHooks{
	

	@When("Click Create Lead Link in My Leads Page")
	public CreateLeadPage clickCreateLeadLink() {
		click(getDriver().findElement(By.linkText(getProperties().getProperty("leads_create"))));
		return new CreateLeadPage();
	}

	@When("Click Find Leads Link in My Leads Page")
	public FindLeadsPage clickFindLeadsLink() {
		click(getDriver().findElement(By.linkText(getProperties().getProperty("leads_find"))));
		return new FindLeadsPage();
	}

	@When("Click Merge Leads Link in My Leads Page")
	public MergeLeadsPage clickMergeLeadsLink() {
		click(getDriver().findElement(By.linkText(getProperties().getProperty("leads_merge"))));
		return new MergeLeadsPage();
	}

	@When("Verify the My Leads Page Title")
	public MyLeadsPage verifyTitle() {
		verifyExactTitle(getProperties().getProperty("myleads_title"));
		return this;
	}

}
