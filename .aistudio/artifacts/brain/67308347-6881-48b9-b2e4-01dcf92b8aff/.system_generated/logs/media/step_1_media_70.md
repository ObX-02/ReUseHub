# ReUseHub Backend

Flask REST API backend for the ReUseHub Community Reuse, Exchange and Donation Management System.

## 1. Project Overview

ReUseHub is a Community Reuse, Exchange and Donation Management System. This backend provides REST APIs to support user authentication, item management, listings, searching and filtering.

**My Role:** Student 2A – Backend Part A

## 2. Technology Stack

- Python 3.13
- Flask
- PostgreSQL
- psycopg2-binary
- python-dotenv
- Werkzeug

## 3. Backend Directory Structure

```text
backend/
│
├── venv/                 # Local virtual environment (not uploaded to GitHub)
├── app.py                # Main Flask application
├── requirements.txt      # Python dependencies
├── .env.example          # Environment variables template
├── README.md             # Backend documentation
└── DEVELOPMENT_LOG.md    # Step-by-step development history
```

## 4. Environment Setup

### Prerequisites

- Python 3.13
- PostgreSQL
- Git
- Visual Studio Code

### Create Virtual Environment

```powershell
python -m venv venv
```

### Activate Virtual Environment

```powershell
.\venv\Scripts\Activate.ps1
```

### Install Dependencies

```powershell
python -m pip install -r requirements.txt
```

## 5. Environment Variables

Create a local `.env` file using `.env.example` as a template.

Required variables:

- DB_HOST
- DB_PORT
- DB_NAME
- DB_USER
- DB_PASSWORD
- SECRET_KEY

Never upload the actual `.env` file or database credentials to GitHub.

## 6. Running the Backend

From the repository root directory, run:

```powershell
.\backend\venv\Scripts\python.exe backend\app.py
```

The development server runs at:

`http://127.0.0.1:5000`

## 7. Currently Implemented API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | Backend welcome message |
| GET | `/api/health` | API health check |

### Health Check Response

```json
{
  "success": true,
  "message": "ReUseHub API is healthy"
}
```

## 8. Database Information

- Database: `re_use_hub_db`
- Database System: PostgreSQL
- Port: `5432`

The existing team database schema is the source of truth. Database tables and columns must not be modified without team approval.

## 9. Development Rules

- Use parameterized SQL queries.
- Store passwords as secure password hashes.
- Validate incoming API data.
- Keep database credentials private.
- Do not commit the virtual environment.
- Work on the assigned backend branch.
- Follow the shared database integration guide.

## 10. Development Progress

The Flask application has been initialized and tested successfully.

The following tasks are completed:

- Python environment setup.
- Virtual environment creation.
- Required package installation.
- Git ignore configuration.
- Environment template creation.
- Flask application initialization.
- Welcome API implementation.
- Health check API implementation.
- Local server testing.

Further backend development will include database connectivity, user registration, login, item management, listing management, search and filtering.

For the actual step-by-step development history and testing records, see `DEVELOPMENT_LOG.md`.


# **Part 1 — Backend kya hota hai?**

ReUseHub ko ek real-world application samjhein.

Is application mein users:

- Account register karenge.
- Login karenge.
- Apni profile update karenge.
- Items donate ya exchange karne ke liye add karenge.
- Apni listings publish karenge.
- Doosre users ki available listings dekhenge.

Yeh sab kaam karwane ke liye application ko ek system chahiye jo user ki requests receive kare, data process kare aur database mein save ya retrieve kare.

Isi system ko **Backend** kehte hain.

**ReUseHub ka overall system**

**Frontend**

HTML, CSS, JavaScript

User buttons, forms, pages aur interface use karta hai.

HTTP Requests / JSON Responses

**Backend — Flask + Python**

Requests receive karta hai, validation aur business logic apply karta hai.

**PostgreSQL Database**

Users, items, categories aur listings ka data store karta hai.

**Example:** User frontend par Register button press karta hai. Frontend backend ko user ka data bhejta hai. Backend data validate karta hai, password hash karta hai aur PostgreSQL mein user ka record save karta hai. Phir frontend ko response milta hai ke registration successful hui ya nahi.

Yahi backend ka basic kaam hai.

# **Part 2 — Aapne backend mein kya technologies use ki hain?**

| Technology      | Project mein kaam                              |
| --------------- | ---------------------------------------------- |
| Python 3.13.17  | Backend programming language                   |
| Flask 3.1.3     | API server aur routes banane ke liye           |
| PostgreSQL 18   | Database                                       |
| psycopg2-binary | Python ko PostgreSQL se connect karne ke liye  |
| python-dotenv   | `.env` se configuration read karne ke liye     |
| Werkzeug        | Password hashing aur verification              |
| itsdangerous    | Signed authentication tokens                   |
| JSON            | Frontend aur backend ke darmiyan data exchange |

### **Flask kya hai?**

Flask Python ka lightweight web framework hai.

Framework ka matlab aisa ready-made structure aur tools jo application develop karna asaan banate hain.

Aapke project mein Flask:

- Server start karta hai.
- API routes define karta hai.
- Frontend ki requests receive karta hai.
- Responses return karta hai.
- HTTP methods handle karta hai.

### **psycopg2 kya hai?**

Python directly PostgreSQL ki tables ko nahi samajhta. `psycopg2` Python aur PostgreSQL ke darmiyan connection banata hai.

Example:

```
conn = get_db_connection()cur = conn.cursor()
```

- `conn` database connection hai.
- `cur` database cursor hai.
- Cursor SQL queries execute karta hai.

### **python-dotenv kya hai?**

Aapke database credentials aur secret configuration `.env` file mein rakhe jaate hain.

Example:

```
DB_HOST=localhost
DB_PORT=5432
DB_NAME=re_use_hub_db
DB_USER=reuse_app
DB_PASSWORD=your_local_password
SECRET_KEY=your_secret_key
```

Actual password aur secret key GitHub par upload nahi karne chahiye.

### **Werkzeug kya karta hai?**

Password ko secure hash mein convert karta hai.

Example:

```
generate_password_hash(password)
```

Aur login ke waqt password verify karta hai:

```
check_password_hash(password_hash, password)
```

Iska faida yeh hai ke database mein original plain-text password store nahi hota.

### **itsdangerous kya karta hai?**

Login ke baad signed token generate aur verify karne ke liye use hota hai.

Jab user login karta hai, backend uske user ID aur role ki information ke saath token generate karta hai. Protected API par request karte waqt frontend token bhejta hai.

# **Part 3 — Route kya hota hai?**

Route backend ka ek specific URL/address hota hai jahan frontend request send karta hai.

Example:

```
@app.route("/api/health", methods=["GET"])def health_check():    return jsonify({        "success": True,        "message": "ReUseHub API is healthy"    })
```

Is code ko samjhein:

- `@app.route` Flask ko batata hai ke kaunsa URL handle karna hai.
- `/api/health` API ka address hai.
- `methods=["GET"]` batata hai ke yeh GET request accept karega.
- `def health_check()` Python function hai jo request handle karega.
- `jsonify()` JSON response return karta hai.

## **HTTP methods kya hote hain?**

| Method | Meaning                    | ReUseHub mein use                               |
| ------ | -------------------------- | ----------------------------------------------- |
| GET    | Data lena                  | Profile, categories, listings dekhna            |
| POST   | Naya data create karna     | Register, login, item create                    |
| PUT    | Existing data update karna | Profile aur item update                         |
| PATCH  | Partial update             | Listing status/location update                  |
| DELETE | Data delete karna          | Is assigned API inventory mein implemented nahi |

Yeh methods backend ko batate hain ke user data ke saath kya action perform karna chahta hai.

# **Part 4 — ReUseHub ke tamam implemented routes**

Yeh aapke Student 2A backend mein implemented route inventory hai.

## **A. General routes**

| Route                  | Method | Kaam                        |
| ---------------------- | ------ | --------------------------- |
| `/`                    | GET    | Backend welcome message     |
| `/api/health`          | GET    | Flask API check             |
| `/api/health/database` | GET    | PostgreSQL connection check |

**Example:** Jab aap `/api/health/database` open karte hain to backend database connection check karta hai. Agar connection successful ho to `database: connected` return hota hai.

## **B. Authentication routes**

| Route                | Method | Kaam               |
| -------------------- | ------ | ------------------ |
| `/api/auth/register` | POST   | New account create |
| `/api/auth/login`    | POST   | User login         |

**Registration ka workflow:**

1. Frontend user ka name, email aur password send karta hai.
2. Backend required fields validate karta hai.
3. Password hash hota hai.
4. User ka record PostgreSQL mein insert hota hai.
5. Success response frontend ko milta hai.

**Login ka workflow:**

1. User email aur password send karta hai.
2. Backend database se user record retrieve karta hai.
3. Password hash verify hota hai.
4. Account status check hota hai.
5. Signed token generate hota hai.
6. Token aur user information response mein return hoti hai.

## **C. User profile routes**

| Route           | Method | Kaam                             |
| --------------- | ------ | -------------------------------- |
| `/api/users/me` | GET    | Logged-in user ka profile        |
| `/api/users/me` | PUT    | Logged-in user ka profile update |

`me` ka matlab current authenticated user hai.

Iska matlab user apna profile dekh ya update kar sakta hai, kisi doosre user ka profile apne token se access nahi kar sakta.

## **D. Category route**

| Route             | Method | Kaam                                  |
| ----------------- | ------ | ------------------------------------- |
| `/api/categories` | GET    | Database ki tamam categories retrieve |

Aapke database mein 8 categories hain:

1. Books
2. Electronics
3. Clothing
4. Furniture
5. Household Items
6. Stationery
7. Sports Equipment
8. Other

Frontend item creation form mein category selection ke liye yeh API use ho sakti hai.

## **E. Item management routes**

| Route                      | Method | Kaam                  |
| -------------------------- | ------ | --------------------- |
| `/api/items`               | POST   | Naya item create      |
| `/api/items/mine`          | GET    | Current user ke items |
| `/api/items/<int:item_id>` | PUT    | Existing item update  |

Example:

User apni book donate karna chahta hai. Woh item ka naam, description, category aur condition provide karega. Backend item ko `items` table mein save karega.

`item_id` har item ki unique identification hoti hai.

## **F. Listing management routes**

| Route                            | Method | Kaam                      |
| -------------------------------- | ------ | ------------------------- |
| `/api/listings`                  | POST   | New listing create        |
| `/api/listings`                  | GET    | Public available listings |
| `/api/listings/mine`             | GET    | Current user ki listings  |
| `/api/listings/<int:listing_id>` | GET    | Specific listing details  |
| `/api/listings/<int:listing_id>` | PATCH  | Listing ki partial update |

**Item aur Listing mein difference:**

- Item ka matlab actual cheez hai, jaise book, chair ya laptop.
- Listing ka matlab us cheez ko donation ya exchange ke liye available karna hai.

Example:

Aap ek book create karti hain. Uska `item_id` 22 hai. Phir us book ke liye Donation listing create karti hain.

Yani item aur listing do alag records hain jo database relationship ke zariye connected hain.

# **Part 5 — Functions kya hote hain?**

Function Python code ka reusable block hota hai jo ek specific task perform karta hai.

Example:

```
def welcome():    return "Welcome to ReUseHub"
```

Jab `welcome()` call hota hai to yeh message return karta hai.

Aapke backend mein functions do major categories mein hain:

1. Helper functions — common tasks perform karte hain.
2. Route handler functions — frontend ki API requests handle karte hain.

### **Important helper functions**

**1.&#x20;**`get_db_connection()`

File: `backend/config/db.py`

Kaam:

- `.env` se database settings read karna.
- PostgreSQL ke saath connection establish karna.
- Database connection return karna.

**2.&#x20;**`get_serializer()`

Authentication token ke liye signed serializer prepare karta hai. Yeh configured `SECRET_KEY` use karta hai.

**3.&#x20;**`get_authenticated_user()`

Kaam:

- Request ka Authorization header check karna.
- Token verify karna.
- Token se user ID retrieve karna.
- Database mein user record check karna.
- Active account ki user information return karna.

**4.&#x20;**`get_my_listings()`

Yeh humne My Listings endpoint ke liye add kiya tha.

Kaam:

- Current user authenticate karna.
- Us user ki items aur listings ko SQL JOIN ke zariye retrieve karna.
- Listing information JSON mein return karna.

### **Route handler functions**

Har route ke saath ek Python function attached hota hai. Woh function us route ki request ka actual kaam perform karta hai.

Misal ke taur par:

```
@app.route("/api/categories", methods=["GET"])def get_categories():    # Database se categories retrieve karne ka logic    ...
```

Yahan `get_categories()` route handler function hai.

# **Part 6 — SQL queries aur database operations**

Backend database mein chaar basic operations perform karta hai. Inhein CRUD kehte hain.

**CRUD operations**

**C — Create**

INSERT

Naya user, item ya listing save karna.

**R — Read**

SELECT

Profile, categories aur listings retrieve karna.

**U — Update**

UPDATE

Profile, item aur listing update karna.

**D — Delete**

DELETE

Record delete karna. Aapke assigned route inventory mein implemented nahi.

### **SQL ke examples**

New item create karna:

```
INSERT INTO public.items (...)
VALUES (...);
```

Items retrieve karna:

```
SELECT *
FROM public.items;
```

Item update karna:

```
UPDATE public.items
SET item_name = %s
WHERE item_id = %s;
```

Aapke backend mein parameterized SQL queries use hoti hain. `%s` placeholders user input ko SQL query se alag rakhte hain, jo SQL injection se protection mein madad karta hai.

### **JOIN kya hota hai?**

Database mein related tables ka data combine karne ke liye JOIN use hota hai.

Example:

```
FROM public.listings l
JOIN public.items i ON l.item_id = i.item_id
JOIN public.categories c ON i.category_id = c.category_id
```

Iska matlab:

- Listing ka record `listings` table se.
- Item ka naam aur condition `items` table se.
- Category ka naam `categories` table se.

Teen tables ka related data ek response mein aa sakta hai.

# **Part 7 — Authentication aur security**

### **Bearer Token kya hota hai?**

Login ke baad frontend token ko `localStorage` mein `reusehub_token` key ke saath store karta hai.

Protected API call mein:

```
headers: {
    "Authorization": `Bearer ${localStorage.getItem("reusehub_token")}`
}
```

Backend is token ko verify karta hai.

- Valid token: user ki identity verify hoti hai.
- Missing ya invalid token: protected request reject hoti hai.
- Inactive account: access deny hota hai.

Aapne iska practical test bhi kiya tha: token ke baghair `/api/users/me` par HTTP `401 Unauthorized` mila.

### **Validation kya hoti hai?**

Validation ka matlab user ke bheje gaye data ko check karna hai.

Aapke tests mein:

- Empty item name reject hua.
- Invalid category ID reject hui.
- `Broken` condition reject hui.
- `Selling` listing type reject hua.
- Non-existent ya unowned item reject hua.
- Empty profile name reject hua.

Isse database mein invalid data save hone se roka jata hai.

# **Part 8 — HTTP Status Codes**

| Code | Meaning               | Aapke project ka example            |
| ---- | --------------------- | ----------------------------------- |
| 200  | OK                    | Data successfully retrieve          |
| 201  | Created               | Item/listing created                |
| 400  | Bad Request           | Invalid input                       |
| 401  | Unauthorized          | Missing/invalid authentication      |
| 403  | Forbidden             | Item user ka nahi ya available nahi |
| 404  | Not Found             | Requested resource nahi mila        |
| 500  | Internal Server Error | Server-side unexpected error        |

Aapke tests mein `200`, `201`, `400`, `401` aur `403` actual responses ke taur par observe hue.

# **Part 9 — Aapke project ka actual tested workflow**

1. **User Registration**

   User account create karta hai.
2. **User Login**

   Backend credentials verify karke token return karta hai.
3. **Create Item**

   User `ReUseHub Test Book` create karta hai.

   Item ID: 22
4. **Create Listing**

   Item 22 ki Donation listing create hoti hai.
5. **My Listings**

   Backend logged-in user ki listing retrieve karta hai.

   Actual result: count = 1
6. **Public Listings**

   Listing public endpoint par bhi retrieve hoti hai.

   Actual result: 7 listings

# **Part 10 — Roman Urdu explanation for DEVELOPMENT_LOG.md**

Neeche wala section aapki English documentation ke bilkul end mein add hoga.

Main isay aise likh rahi hoon ke aap is se concepts seekh bhi sakein aur instructor ke saamne apne assigned backend ka kaam explain bhi kar sakein.

**Ek zaroori baat:** Aapki actual `app.py` ki complete current source file mere saamne is waqt nahi hai. Isliye neeche implemented routes aur confirmed helper functions ki explanation hai; main un functions ke exact names ya extra code features invent nahi karungi jo verify nahi kiye gaye.

Agar aap apni latest `backend/app.py` file yahan upload kar dein, to main uske har function, import, route aur important code block ko line-by-line explain karke isi guide mein include kar sakti hoon.

---

# Part 11: Complete Backend Explanation in Roman Urdu

## 1. Backend Kya Hota Hai?

Backend kisi bhi web application ka woh hissa hota hai jo application ke andar hone wale main operations handle karta hai.

ReUseHub mein frontend user ko website ka interface dikhata hai, jabke backend user ki requests receive karta hai, un par processing karta hai aur PostgreSQL database se data save ya retrieve karta hai.

Example:

Jab koi user ReUseHub par account register karta hai to frontend uska name, email aur password backend ko send karta hai. Backend data validate karta hai, password ko hash karta hai aur user ka record database mein save karta hai.

Is tarah backend frontend aur database ke darmiyan communication establish karta hai.

## 2. ReUseHub Mein Backend Ka Kya Kaam Hai?

Hamare ReUseHub project mein backend ke main responsibilities yeh hain:

1. Users ke accounts register karna.
2. Users ko login karwana.
3. Authentication token generate aur verify karna.
4. Users ki profile retrieve aur update karna.
5. Database se categories retrieve karna.
6. Users ke items create aur update karna.
7. Users ke apne items retrieve karna.
8. Items ki Donation aur Exchange listings create karna.
9. Public listings retrieve karna.
10. Individual listing ki details retrieve karna.
11. Users ki apni listings retrieve karna.
12. Listing ka status, location aur exchange preferences update karna.
13. Invalid data aur unauthorized requests reject karna.
14. PostgreSQL database connection manage karna.

## 3. Backend Mein Kaunsi Technologies Use Hui Hain?

**Python:** Backend ki programming language hai. Is mein functions, conditions, variables aur database operations likhe gaye hain.

**Flask:** Python framework hai jo API server create karta hai aur frontend ki HTTP requests handle karta hai.

**PostgreSQL:** Database hai jahan users, items, categories aur listings ka data store hota hai.

**psycopg2-binary:** Python application ko PostgreSQL database ke saath connect karta hai.

**python-dotenv:** `.env` file se database configuration aur secret settings load karta hai.

**Werkzeug:** Password ko hash karne aur login ke waqt password verify karne ke liye use hota hai.

**itsdangerous:** Login ke baad signed authentication token generate aur verify karne ke liye use hota hai.

**JSON:** Frontend aur backend ke darmiyan data exchange ka format hai.

## 4. Route Kya Hota Hai?

Route backend ka ek URL address hota hai jahan frontend apni request send karta hai.

Example:

`GET /api/categories`

Jab frontend is address par GET request send karta hai to backend database se categories retrieve karke JSON response return karta hai.

Flask mein route define karne ke liye `@app.route()` decorator use hota hai.

Is decorator mein route ka URL aur allowed HTTP methods specify kiye jaate hain.

## 5. HTTP Methods Kya Hote Hain?

**GET:** Database se data retrieve karne ke liye.

**POST:** Naya record create karne ke liye.

**PUT:** Existing record ko update karne ke liye.

**PATCH:** Existing record ke selected fields update karne ke liye.

**DELETE:** Record delete karne ke liye. Hamare listed Student 2A endpoints mein DELETE route implement nahi hai.

## 6. Python Function Kya Hota Hai?

Function Python code ka ek reusable block hota hai jo ek particular task perform karta hai.

Example:

`def get_categories():`

Yahan `def` Python ka keyword hai jo function define karta hai.

Function ke andar likha gaya code us function ka actual task perform karta hai.

ReUseHub mein route handler functions frontend ki requests receive karte hain aur unke mutabiq database operations perform karte hain.

## 7. Important Backend Helper Functions

**get_db_connection():**

Yeh function `backend/config/db.py` mein hai.

Iska kaam `.env` file se database settings read karna aur PostgreSQL ke saath connection establish karna hai.

**get_serializer():**

Yeh authentication ke liye signed token serializer prepare karta hai. Ismein configured SECRET_KEY use hoti hai.

**get_authenticated_user():**

Yeh protected APIs ke liye current user ki authentication verify karta hai.

Yeh request ke Authorization header se token leta hai, token verify karta hai aur database se user ka record retrieve karta hai.

**get_my_listings():**

Yeh My Listings API ka route handler hai. Iska kaam logged-in user ki apni listings retrieve karna hai.

## 8. Database Cursor Kya Hota Hai?

Database connection establish hone ke baad cursor create kiya jata hai.

Cursor SQL queries execute karta hai aur database se records retrieve karta hai.

Example:

`cur = conn.cursor()`

`cur.execute()` SQL query execute karta hai.

`cur.fetchone()` ek record retrieve karta hai.

`cur.fetchall()` multiple records retrieve karta hai.

Kaam complete hone ke baad cursor aur database connection close karna chahiye.

## 9. CRUD Operations Kya Hote Hain?

CRUD database ke chaar basic operations hain.

**Create — INSERT**

Naya user, item ya listing database mein save karna.

**Read — SELECT**

Database se user, item, category ya listing ka data retrieve karna.

**Update — UPDATE**

Existing profile, item ya listing ka data change karna.

**Delete — DELETE**

Database se record remove karna. Yeh operation hamare assigned route inventory mein implement nahi kiya gaya.

## 10. SQL JOIN Kya Hota Hai?

JOIN database ki related tables ko combine karne ke liye use hota hai.

ReUseHub mein `listings`, `items` aur `categories` tables related hain.

Jab user apni listing retrieve karta hai to backend JOIN use karke listing ka data, item ka naam aur category ka naam ek saath retrieve kar sakta hai.

## 11. Authentication Kya Hoti Hai?

Authentication ka matlab verify karna hai ke request bhejne wala user kaun hai.

Jab user login karta hai to backend uske credentials verify karke signed token generate karta hai.

Frontend is token ko `reusehub_token` ke naam se localStorage mein store karta hai.

Protected API ko request bhejte waqt frontend token Authorization header mein send karta hai.

Backend token verify karke user ko identify karta hai.

Agar token missing ya invalid ho to protected API request reject kar di jaati hai.

## 12. Validation Kya Hoti Hai?

Validation ka matlab user ke input ko check karna hai ke woh correct aur acceptable hai ya nahi.

Example:

- Item ka naam empty nahi hona chahiye.
- Category ID database mein exist karni chahiye.
- Item condition allowed values mein se honi chahiye.
- Listing type Donation ya Exchange honi chahiye.
- User sirf apne item ki listing create kar sake.
- Profile name valid length ka hona chahiye.

Validation se incorrect data database mein save hone se roka jata hai.

## 13. Parameterized SQL Query Kya Hoti Hai?

Parameterized query mein user ka input directly SQL query ke andar concatenate nahi kiya jata.

Example:

`cur.execute("SELECT * FROM public.users WHERE email = %s", (email,))`

Yahan `%s` placeholder hai aur email separate parameter ke taur par pass hoti hai.

Is approach se SQL injection ke risk ko reduce karne mein madad milti hai.

## 14. API Response Kya Hota Hai?

Jab frontend backend ko request send karta hai to backend response return karta hai.

Response mein success ya failure, message aur zaroorat ke mutabiq data hota hai.

Example:

`{"success": true, "message": "Item created successfully"}`

HTTP status code batata hai ke request ka result kya raha.

- 200: Request successful.
- 201: Naya record create hua.
- 400: User ne invalid data send kiya.
- 401: Authentication required ya invalid.
- 403: Request ki permission nahi.
- 404: Resource nahi mila.
- 500: Server-side error.

## 15. ReUseHub Ke Item Aur Listing Mein Difference

Item actual cheez hoti hai jo user ke paas available hai.

Example: Ek book.

Listing us item ko Donation ya Exchange ke liye available karne ka record hoti hai.

Example: User apni book ko Donation ke liye list karta hai.

Isliye `items` aur `listings` database mein alag tables hain aur `item_id` ke through connected hain.

## 16. Hamare Project Ka Complete Workflow

1. User registration API ke through account create karta hai.
2. User login API ke through login karta hai.
3. Backend authentication token generate karta hai.
4. User categories retrieve karta hai.
5. User apna item create karta hai.
6. Backend item ko PostgreSQL mein save karta hai.
7. User us item ki Donation ya Exchange listing create karta hai.
8. Backend item ownership verify karta hai.
9. Listing database mein save hoti hai.
10. User My Listings API se apni listings retrieve karta hai.
11. Doosre users Public Listings API se available listings dekh sakte hain.

## 17. Mere Backend Ki Testing

Maine apne backend mein successful requests ke saath invalid requests bhi test ki hain.

Test results:

- Registration aur login tested.
- Profile GET aur UPDATE tested.
- Categories retrieval tested.
- Item creation tested.
- My Items tested.
- Listing creation tested.
- Public Listings tested.
- My Listings tested.
- Database connection tested.
- Unauthorized access rejected.
- Empty item name rejected.
- Invalid category rejected.
- Invalid condition rejected.
- Invalid listing type rejected.
- Non-existent ya unowned item rejected.
- Invalid profile name rejected.
- Existing profile data preserve hui.

Complete item-to-listing workflow bhi successfully test kiya gaya.

## 18. Student 2A Ki Project Responsibility

Meri assigned responsibility ReUseHub ke Backend Part A ko develop aur test karna hai.

Mere implemented backend ka focus authentication, user profiles, categories, items aur listings par hai.

Database schema Student 1 ke prepared design ke mutabiq use kiya gaya hai.

Frontend Student 4 ka existing work preserve kiya gaya hai.

Requests, transactions, reviews aur admin ke assigned backend modules Student 3 ki responsibility hain.

## 19. Final Conclusion

ReUseHub ka backend frontend aur PostgreSQL database ke darmiyan communication establish karta hai.

Flask API routes user requests receive karte hain, Python functions business logic execute karte hain, psycopg2 database operations perform karta hai aur JSON responses frontend ko return hote hain.

Maine Student 2A ke assigned authentication, profile, category, item aur listing modules implement aur test kiye hain.

**Mera objective:** ReUseHub ke users ko secure aur reliable backend services provide karna, taake woh accounts manage kar saken, items add kar saken aur Donation ya Exchange listings create aur retrieve kar saken.

## **Ab aapko kis tarah seekhna chahiye?**

Main chahti hoon ke hum sirf document paste karke khatam na karein. Aapko actual code bhi samajhna hai.

Isliye agla step yeh hai: **apni latest&#x20;**`backend/app.py`**&#x20;file upload karein.**

Main uske baad aapko:

- Har import ka matlab.
- Har variable ka role.
- Har function ki line-by-line explanation.
- Har route ke code ka breakdown.
- SQL queries ka matlab.
- Authentication ka complete process.
- Frontend se backend tak request ka flow.

Roman Urdu mein samjhaungi aur phir documentation ke Roman Urdu section ko exact source code ke mutabiq complete karenge.

Is tarah aap sirf apna project run nahi karengi, balkay instructor ko confidently explain bhi kar sakengi.&#x20;