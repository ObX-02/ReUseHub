\# ReUseHub Backend - Development Log



\## Project Information



\- \*\*Project:\*\* ReUseHub - Community Reuse, Exchange \& Donation Management System

\- \*\*Role:\*\* Student 2A - Backend Part A

\- \*\*Backend Technology:\*\* Python and Flask

\- \*\*Database:\*\* PostgreSQL

\- \*\*Assigned Git Branch:\*\* `student-2A-ruqiya-backend`



\---



\# Phase 1: Development Environment Setup



\### 1. Python Installation



Installed Python 3.13.17 (64-bit) using Windows Package Manager.



Command:



```powershell

winget install Python.Python.3.13

```



Python executable location:



```text

C:\\Users\\novel\\AppData\\Local\\Programs\\Python\\Python313\\python.exe

```



\### 2. Backend Directory



Created the `backend` directory inside the repository.



\### 3. Virtual Environment



Created an isolated Python virtual environment.



Command:



```powershell

python -m venv venv

```



\### 4. Virtual Environment Activation



Activated the virtual environment through PowerShell.



Command:



```powershell

.\\venv\\Scripts\\Activate.ps1

```



A temporary execution policy was used for the current PowerShell process.



\### 5. Pip Update



Updated pip using:



```powershell

python -m pip install --upgrade pip

```



\### 6. Backend Dependencies



Installed the required packages:



```powershell

python -m pip install flask psycopg2-binary python-dotenv werkzeug

```



Installed packages:



\- Flask 3.1.3

\- psycopg2-binary 2.9.13

\- python-dotenv 1.2.4

\- Werkzeug 3.1.9



\### 7. Dependency Verification



Verified successful imports of Flask, psycopg2, dotenv and Werkzeug.



\*\*Result:\*\* All backend packages imported successfully.



\### 8. Git Ignore Configuration



Created the repository root `.gitignore` file.



Excluded:



\- Python cache files

\- Virtual environments

\- Environment files and secrets

\- Testing cache

\- IDE configuration files



The `.env.example` file remains allowed in Git.



\### 9. Environment Configuration Template



Created `backend/.env.example`.



Configuration keys:



```env

DB\_HOST=localhost

DB\_PORT=5432

DB\_NAME=re\_use\_hub\_db

DB\_USER=reuse\_app

DB\_PASSWORD=

SECRET\_KEY=

```



Actual passwords and secret keys have not been added to the template.



\### 10. Requirements File



Created `backend/requirements.txt` containing the required backend package versions.



\---



\# Phase 2: Initial Flask Application



\### 11. Flask Application



Created `backend/app.py` using Flask.



Implemented:



\- `GET /`

\- `GET /api/health`



The homepage returns a welcome message and backend status.



The health endpoint returns the API health status.



\### 12. Starting the Development Server



Command used:



```powershell

.\\backend\\venv\\Scripts\\python.exe backend\\app.py

```



Development server address:



```text

http://127.0.0.1:5000

```



\### 13. Initial API Testing



\*\*Test 1: GET /\*\*



Result: PASSED



\*\*Test 2: GET /api/health\*\*



Result: PASSED



Both endpoints were tested successfully in the browser.



\---



\# Phase 3: PostgreSQL Database Integration



\### 14. PostgreSQL Setup



Installed and configured PostgreSQL 18.



Database name:



```text

re\_use\_hub\_db

```



Used the database scripts prepared by Student 1.



The existing database schema was preserved.



\### 15. Database Connection Module



Created:



```text

backend/config/db.py

```



Implemented the `get\_db\_connection()` function using psycopg2.



Database configuration is loaded through `python-dotenv`.



Database credentials are stored in the local `.env` file and are not committed to Git.



\### 16. Database Connection Testing



Implemented:



```text

GET /api/health/database

```



Test result: PASSED



HTTP Status: `200 OK`



Response:



```json

{

&#x20; "database": "connected",

&#x20; "message": "ReUseHub database connection is healthy",

&#x20; "success": true

}

```



\---



\# Phase 4: Authentication and User Management



\### 17. User Registration API



Implemented:



```text

POST /api/auth/register

```



Features:



\- User registration

\- Required field validation

\- Email validation

\- Password length validation

\- Password hashing

\- Duplicate account handling



\### 18. User Login API



Implemented:



```text

POST /api/auth/login

```



Features:



\- Email and password verification

\- Password hash verification

\- Account status validation

\- Authentication token generation

\- User information response



\### 19. Authentication Protection



Implemented token-based authentication using `itsdangerous`.



Protected routes verify the user's authentication token before allowing access.



\### 20. User Profile APIs



Implemented:



```text

GET /api/users/me

PUT /api/users/me

```



Features:



\- Retrieve authenticated user's profile

\- Update profile information

\- Validate profile fields

\- Preserve existing profile data when invalid updates are rejected



\---



\# Phase 5: Categories and Items Management



\### 21. Categories API



Implemented:



```text

GET /api/categories

```



Successfully retrieved all 8 existing database categories.



Result: PASSED



\### 22. Item Creation API



Implemented:



```text

POST /api/items

```



Features:



\- Create an item for the authenticated user

\- Validate item name

\- Validate category ID

\- Validate item condition

\- Store item information in PostgreSQL



\### 23. My Items API



Implemented:



```text

GET /api/items/mine

```



Retrieves items belonging to the authenticated user.



\### 24. Item Update API



Implemented:



```text

PUT /api/items/<int:item\_id>

```



Allows the authenticated owner to update their own item.



Ownership verification is applied.



\---



\# Phase 6: Listings Management



\### 25. Create Listing API



Implemented:



```text

POST /api/listings

```



Features:



\- Create Donation or Exchange listings

\- Validate listing type

\- Verify item existence

\- Verify item ownership

\- Store listing information in PostgreSQL



\### 26. Public Listings API



Implemented:



```text

GET /api/listings

```



Features:



\- Retrieve available public listings

\- Retrieve related item information

\- Retrieve category information

\- Support available listing filters



\### 27. Listing Details API



Implemented:



```text

GET /api/listings/<int:listing\_id>

```



Retrieves details of an individual listing.



\### 28. Update Listing API



Implemented:



```text

PATCH /api/listings/<int:listing\_id>

```



Features:



\- Update listing status

\- Update listing location

\- Update exchange preferences

\- Verify listing ownership



\### 29. My Listings API



Implemented:



```text

GET /api/listings/mine

```



Retrieves listings created by the authenticated user.



Uses the relationship between:



\- `listings`

\- `items`

\- `categories`



The API returns the user's listing information in descending order of listing date.



\---



\# Phase 7: Functional and Integration Testing



\### 30. Authentication Testing



Successfully tested:



\- User registration

\- User login

\- Authentication token generation

\- Protected profile access

\- Profile retrieval

\- Profile update



\### 31. Item and Listing Workflow Testing



Successfully tested the complete workflow:



1\. Retrieved existing categories.

2\. Created a test item.

3\. Retrieved the item using My Items API.

4\. Retrieved its item ID.

5\. Created a Donation listing for that item.

6\. Retrieved the listing using My Listings API.

7\. Verified the listing in the public listings API.



Test item:



```text

Item Name: ReUseHub Test Book

Category: Books

Category ID: 1

Condition: Good

Item ID: 22

```



Listing type:



```text

Donation

```



Final My Listings API result:



```json

{

&#x20; "count": 1,

&#x20; "listings": \[],

&#x20; "success": true

}

```



The actual response returned one listing in the array.



\*\*Result:\*\* Item-to-listing workflow PASSED.



\### 32. Edge-Case and Security Testing



The following tests were performed successfully:



| Test | Expected Result | Actual Result |

|---|---|---|

| Access profile without token | 401 Unauthorized | PASSED |

| Empty item name | 400 Bad Request | PASSED |

| Invalid category ID | 400 Bad Request | PASSED |

| Invalid item condition | 400 Bad Request | PASSED |

| Invalid listing type | 400 Bad Request | PASSED |

| Non-existent or unowned item | 403 Forbidden | PASSED |

| Empty profile name | 400 Bad Request | PASSED |

| Profile data preservation | Existing data unchanged | PASSED |



\### 33. Final API Verification



| API | Result |

|---|---|

| Database Health | PASSED |

| Categories | PASSED |

| My Items | PASSED |

| Public Listings | PASSED |

| My Listings | PASSED |

| Authentication | PASSED |

| Profile Retrieval | PASSED |



Additional observed results:



\- Database health: HTTP 200

\- Public listings: 7 records

\- My items: 1 record

\- My listings: 1 record



\---



\# Current Progress



\## Completed



\- Python installation

\- Virtual environment setup

\- Backend dependency installation

\- Git ignore configuration

\- `.env.example` creation

\- `requirements.txt` creation

\- Initial Flask application

\- PostgreSQL setup

\- Database connection module

\- Database health API

\- User registration API

\- User login API

\- Authentication

\- User profile GET and UPDATE APIs

\- Categories API

\- Item creation API

\- My Items API

\- Item update API

\- Listing creation API

\- Public Listings API

\- Listing details API

\- Listing update API

\- My Listings API

\- Functional API testing

\- Item-to-listing workflow testing

\- Edge-case and security testing



\## Pending



\- Final README documentation review

\- Final code review

\- Frontend/backend integration coordination with Student 4

\- Coordination with other team members for shared integration

\- Final Git status verification

\- Selective staging of Student 2A files

\- Commit and push to assigned branch

\- Final project demonstration preparation



\---



\# Development Rules



1\. Existing PostgreSQL schema is the source of truth.

2\. Do not rename or modify existing database tables and columns without team approval.

3\. Use parameterized SQL queries.

4\. Never commit actual credentials or passwords.

5\. Never commit the virtual environment.

6\. All backend development must remain on the assigned student branch.

7\. Preserve other students' assigned frontend, database and backend work.

8\. Coordinate shared API contract changes with the relevant team members.

9\. Record completed work and testing results in this document.



\---



\*\*Development Log Status:\*\* Updated with implemented backend features and observed testing results.



\*\*Assigned Role:\*\* Student 2A - Backend Part A

