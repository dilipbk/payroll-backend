# Admin and Stakeholder Guide

A plain-language guide to managing users, roles, and access policies in the Payroll system. No technical knowledge required.

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Key Terminology](#2-key-terminology)
3. [How Authentication Works](#3-how-authentication-works)
4. [Understanding Roles](#4-understanding-roles)
5. [Understanding Policies](#5-understanding-policies)
6. [Managing Users](#6-managing-users)
7. [Common Scenarios](#7-common-scenarios)
8. [Security Considerations](#8-security-considerations)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. Introduction

This system manages user accounts, roles, and access policies for your organization. It controls who can do what, ensuring security while enabling teams to work efficiently.

At its core, the system answers three questions for every action a user takes:

- **Who is this person?** (Authentication — verified by username and password)
- **What are they trying to do?** (The specific action, like "view a user" or "create a role")
- **Are they allowed to do it?** (Authorization — determined by their roles and the policies attached to those roles)

The system comes pre-configured with sensible defaults: an Admin account with full access, and built-in policies that allow every user to view and edit their own profile. From there, you can create custom roles and policies to match your organization's structure.

Everything in this guide can be done through the API or through any admin interface built on top of it. The concepts are the same regardless of how you interact with the system.

---

## 2. Key Terminology

Understanding these terms will make the rest of this guide straightforward.

### Core Concepts

**User**
An individual with an account in the system. Every user has a first name, last name, username (unique), email address (unique), and one or more assigned roles. Users can be active or inactive.

**Role**
A named group that represents a job function or responsibility level. Examples include "Admin", "HR Manager", "Department Head", or "Auditor". Roles are created by administrators and assigned to users. A user can have multiple roles. Roles on their own do not grant any access — they must have policies attached to them.

**Policy**
A rule that explicitly says "allow" or "deny" specific actions for specific roles. Policies are the core mechanism that controls access. Each policy specifies:
- Whether it allows or denies access
- Which actions it covers
- Which roles it applies to (or whether it applies to everyone)
- Optional conditions that must be met
- Optional field restrictions that limit which data is visible

**Action**
A specific operation that a user can perform. Actions are named in a "resource:action" format. For example, "view the list of users", "create a new role", or "delete a policy". The system has 19 defined actions across three areas: users, roles, and policies.

### Policy Properties

**Condition**
An extra rule attached to a policy that must be true for the policy to take effect. For example, a condition might say "only when the user is viewing their own profile" or "only when the request comes from the office network". Conditions make policies more precise without creating separate policies for every situation.

**Field Restriction**
A list of specific data fields that a policy grants access to. When field restrictions are set, the user can only see or modify those specific fields. For example, a self-edit policy might restrict users to editing only their name and email, preventing them from changing their active status or role assignments.

**Priority**
A number that determines the order in which policies are evaluated. Higher numbers are evaluated first. When multiple policies apply to the same action, priority determines which one takes precedence. The system's built-in policies use high priority numbers (1000 for admin access, 9999 for the inactive-user block) to ensure they are always evaluated first.

### Special Policy Types

**Global Policy**
A policy that applies to every user in the system, regardless of what roles they have. Global policies are used for system-wide rules, like "all users can view their own profile" or "inactive users cannot do anything". You do not need to assign global policies to specific roles — they apply automatically.

**System Policy**
A built-in policy that was created during system setup and cannot be modified or deleted. System policies protect core behaviors that should never be accidentally changed. The four default policies are all system policies.

**System Role**
A built-in role that was created during system setup and cannot be modified or deleted. The "Admin" role is the only system role.

### Authentication Terms

**Access Token**
A short-lived digital pass (valid for 15 minutes) that proves who a user is. Every request to the system includes this token. When it expires, it is automatically refreshed using the refresh token — the user does not need to log in again.

**Refresh Token**
A longer-lived digital pass (valid for 7 days) used to obtain a new access token when the current one expires. This happens automatically in the background. If the refresh token also expires, the user must log in again with their username and password.

---

## 3. How Authentication Works

Authentication is the process of verifying a user's identity. Here is what happens step by step:

### Logging In

1. The user enters their username and password
2. The system checks whether the account exists and is not locked
3. If the account is locked (due to too many failed attempts), the login is rejected with a message indicating when the lock expires
4. If the account exists and is not locked, the system verifies the password
5. If the password is wrong, the system increments the failed attempt counter. After 5 wrong attempts, the account is locked for 15 minutes
6. If the password is correct, the failed attempt counter is reset to zero
7. The system issues two tokens: a short-lived access token (15 minutes) and a longer-lived refresh token (7 days)
8. The user is now authenticated and can make requests

### Staying Logged In

- Every request includes the access token to prove the user's identity
- When the access token expires (after 15 minutes), the system automatically uses the refresh token to issue a new access token
- This happens seamlessly — the user does not need to do anything
- Each time a refresh token is used, it is replaced with a new one (this is called "token rotation" and is a security measure)
- If a user does not interact with the system for 7 days, the refresh token expires and they must log in again

### Logging Out

- When a user logs out, their current refresh token is invalidated
- They must log in again to get new tokens
- This prevents anyone from using old tokens after a logout

### Account Lockout

- If a user enters the wrong password 5 times in a row, their account is locked
- The lockout lasts for 15 minutes
- After 15 minutes, the account automatically unlocks and the user can try again
- A successful login resets the failed attempt counter to zero
- Administrators can investigate locked accounts but the lockout resolves automatically

---

## 4. Understanding Roles

Roles are the organizational building blocks of the access control system. Think of them as job titles from a security perspective — they define what category of access a person should have.

### How Roles Work

- A role is simply a named label with policies attached to it
- Roles themselves do not grant any access — it is the policies linked to the role that determine what the user can do
- A user can have one or more roles
- When a user has multiple roles, all policies from all their roles are combined
- Removing a role from a user immediately removes all access granted by that role's policies

### The Built-In Admin Role

The system comes with one built-in role: **Admin**.

- The Admin role has the "Admin Full Access" policy attached, which allows every action in the system
- The Admin role is a system role — it cannot be renamed, modified, or deleted
- The seeded admin user is assigned this role during initial setup
- You can assign the Admin role to additional users if they need full system access

### Creating Custom Roles

You can create roles to match your organization's structure. Some examples:

| Role Name | Typical Use |
|---|---|
| HR Manager | Manages employee accounts and profiles |
| Department Head | Views team members, limited editing |
| Auditor | Read-only access to all data for compliance |
| Team Lead | Views and updates their team's information |
| Finance Manager | Manages payroll-related data |
| Support Staff | Limited access for help desk operations |

When creating a role, you provide:
- **Name**: A human-readable name (e.g., "HR Manager")
- **Slug**: A URL-friendly identifier (e.g., "hr-manager") — this is auto-generated if not provided
- **Description**: An optional explanation of the role's purpose

### Role Assignment

- Roles are assigned to users during user creation or by updating an existing user
- Assigning roles replaces the user's current role set entirely — it is not additive
- To add a role without removing existing ones, include all current roles plus the new one
- A user with no roles has no role-based policies — they can only do what global policies allow (like viewing their own profile)

### Best Practices for Roles

- **Keep roles aligned with job functions** — "HR Manager" is better than "Level 3 Access"
- **Fewer roles is better** — aim for 5-10 roles, not 50
- **Do not duplicate the Admin role** — if someone needs full access, assign them the Admin role directly
- **Use descriptive names** — other administrators should understand what a role means just from its name
- **Document your roles** — keep a record of what each role is intended for and which policies are attached

---

## 5. Understanding Policies

Policies are the rules that control access. Every time a user tries to do something, the system checks their policies to decide whether to allow or deny the action.

### The Deny-Always-Wins Rule

This is the most important concept in the policy system. When multiple policies apply to the same action:

| Allow Policies Present | Deny Policies Present | Result |
|---|---|---|
| Yes | No | **Allowed** — at least one policy explicitly permits it |
| No | No | **Denied** — no explicit permission means no access |
| Yes | Yes | **Denied** — deny always wins, even if there is an allow |
| No | Yes | **Denied** — explicitly blocked |

The key takeaway: **a deny policy will always override an allow policy**, regardless of priority. This ensures that security restrictions cannot be accidentally bypassed by creating a new allow policy.

### Available Actions

The system defines 19 actions, organized by area:

**User Management**

| Action | Description |
|---|---|
| View user list | See the list of all users in the system |
| View user details | See the full profile of a specific user |
| Create users | Add new user accounts |
| Update users | Modify existing user accounts |
| Delete users | Remove user accounts (soft delete — can be recovered) |
| Assign roles | Change which roles are assigned to a user |
| View user policies | See which policies apply to a specific user |

**Role Management**

| Action | Description |
|---|---|
| View role list | See the list of all roles |
| View role details | See the full details of a specific role |
| Create roles | Add new roles |
| Update roles | Modify existing roles |
| Delete roles | Remove roles |
| Assign policies to roles | Change which policies are attached to a role |

**Policy Management**

| Action | Description |
|---|---|
| View policy list | See the list of all policies |
| View policy details | See the full details of a specific policy |
| Create policies | Add new policies |
| Update policies | Modify existing policies |
| Delete policies | Remove policies |
| View policy schema | See the available options for building policies |

### Conditions: Making Policies Smarter

Conditions let you add "if" statements to policies. Instead of creating separate policies for every situation, you can create one policy with conditions that control when it applies.

**Practical Condition Presets**

| Condition Name | What It Does | Example Use |
|---|---|---|
| Self Only | The policy only applies when a user is accessing their own data | "Users can view their own profile" |
| Active Users Only | The policy only applies to users whose accounts are active | "Block all actions for deactivated accounts" |
| IP-Based | The policy only applies when the request comes from a specific network | "Deny access from outside the office" |
| Time-Based | The policy only applies during certain hours or dates | "Allow access only during business hours" |

Conditions compare an attribute (like the user's ID or the request's IP address) against a value using an operator (like "equals" or "is in list"). The system supports:

- **Equals / Not equals** — exact match or exclusion
- **Greater than / Less than** — numeric comparisons
- **In list / Not in list** — membership in a set of values
- **Exists** — whether an attribute is present
- **Pattern match** — whether a value matches a pattern

### Field Restrictions: Controlling Data Visibility

Field restrictions limit which specific pieces of data a user can see or modify. This is useful when you want someone to have access to a resource but not all of its information.

For example, the built-in "Self Profile Update" policy allows users to edit their own profile, but only these specific fields:
- First name
- Last name
- Email address
- Contact number

The user cannot change their own:
- Active status (this is an admin action)
- Role assignments (this is an admin action)
- Username (fixed after creation)

When multiple allow policies apply to the same action, their field restrictions are combined. The user sees the union of all permitted fields across all matching policies.

### Priority: Controlling Evaluation Order

Every policy has a priority number. Higher numbers are evaluated first. This matters when you want certain policies to take precedence.

The built-in policies use these priorities:
- **Priority 9999**: Deny Inactive Users — evaluated first, blocks everything for deactivated accounts
- **Priority 1000**: Admin Full Access — evaluated after the inactive check
- **Priority 100**: Self Profile Read and Self Profile Update — evaluated after admin access

When you create custom policies, choose priority numbers that reflect your intended evaluation order. A good practice:
- **9000+**: Critical security restrictions (deny policies)
- **1000-8999**: Role-based access (standard allow/deny policies)
- **1-999**: Fine-grained or low-priority adjustments

### The Four Default Policies

The system ships with four built-in policies that establish the baseline security model:

**1. Admin Full Access**

- **Effect**: Allow
- **Applies to**: Admin role only
- **Actions**: Everything (wildcard)
- **Priority**: 1000
- **Purpose**: Grants the Admin role unrestricted access to every action in the system. This is a system policy and cannot be modified or deleted.

**2. Self Profile Read**

- **Effect**: Allow
- **Applies to**: Everyone (global policy)
- **Actions**: View user details
- **Condition**: Only when viewing your own profile
- **Priority**: 100
- **Purpose**: Every user can view their own profile information. This works by checking if the requested user ID matches the logged-in user's ID.

**3. Self Profile Update**

- **Effect**: Allow
- **Applies to**: Everyone (global policy)
- **Actions**: Update users
- **Condition**: Only when updating your own profile
- **Field Restrictions**: First name, last name, email, contact number only
- **Priority**: 100
- **Purpose**: Every user can edit limited fields on their own profile. They cannot change their active status, roles, or username.

**4. Deny Inactive Users**

- **Effect**: Deny
- **Applies to**: Everyone (global policy)
- **Actions**: Everything (wildcard)
- **Condition**: Only when the user's account is inactive
- **Priority**: 9999 (highest — evaluated first)
- **Purpose**: Immediately blocks all actions for any deactivated user account. Because deny always wins and this has the highest priority, no other policy can override it. This is the mechanism that makes deactivating a user effective.

---

## 6. Managing Users

### Creating a User

When creating a new user, you provide:

| Field | Required | Description |
|---|---|---|
| First name | Yes | The user's first name |
| Last name | Yes | The user's last name |
| Username | Yes | A unique login name — cannot be changed after creation |
| Email | Yes | A unique email address |
| Password | Yes | Must be at least 8 characters, include an uppercase letter and a number |
| Roles | No | One or more roles to assign immediately |

If no roles are assigned at creation, the user will only have access granted by global policies (viewing and editing their own profile).

### Viewing Users

Administrators can view:
- **User list**: Shows all users with basic information, supports pagination
- **User details**: Shows the full profile of a specific user
- **User policies**: Shows all policies that apply to a specific user, combining their role-based policies and global policies

### Updating a User

Administrators can update any user's profile information, active status, and role assignments.

Regular users can update their own profile through the self-edit capability, but only the fields permitted by the Self Profile Update policy: first name, last name, email, and contact number.

### Assigning Roles

When assigning roles to a user:
- You provide the complete list of roles the user should have
- This replaces their current roles entirely
- To add a new role while keeping existing ones, include all current roles plus the new one in the assignment
- Removing all roles leaves the user with only global policy access

Changes take effect immediately — the next request the user makes will be evaluated against their new set of policies.

### Deactivating vs. Deleting a User

There are two ways to remove a user's access:

**Deactivating** (setting active status to false):
- The user's account remains in the system
- The "Deny Inactive Users" policy immediately blocks all their actions
- The user cannot log in or perform any operation
- The account can be reactivated at any time by setting active status back to true
- This is the recommended approach for temporary suspensions or employee departures where you may need to retain the account

**Deleting** a user:
- The user is removed from the system using a soft delete mechanism
- The account is not permanently destroyed — it can be recovered if needed
- This is appropriate when you are certain the account is no longer needed
- Deleted users cannot log in or be found through normal user searches

**Recommendation**: Deactivate users rather than deleting them. It is easier to reactivate an account than to recover a deleted one, and deactivation provides an immediate and complete access block.

### Viewing Effective Policies

For any user, you can view the complete set of policies that apply to them. This combines:
- Policies from all of the user's roles
- Global policies that apply to everyone

This view is useful for troubleshooting access issues — you can see exactly which policies are granting or denying specific actions for a given user.

---

## 7. Common Scenarios

These scenarios show how to configure the system for typical organizational needs.

### Scenario 1: Set Up an HR Manager

**Goal**: Create a user who can manage employee accounts but cannot access role or policy settings.

**Steps**:
1. Create a role called "HR Manager"
2. Create an "allow" policy with the following actions: view user list, view user details, create users, update users. Assign this policy to the HR Manager role.
3. Create the user account and assign the "HR Manager" role

**Result**: The HR Manager can:
- View all users in the system
- View detailed profiles of any user
- Create new user accounts
- Update existing user accounts

The HR Manager cannot:
- Delete users
- Assign roles to users
- View, create, or modify roles
- View, create, or modify policies

**Optional enhancement**: If the HR Manager should also be able to assign roles (but not create or modify them), add the "Assign roles" action to the policy.

### Scenario 2: Employee Self-Access

**Goal**: Allow every employee to view and edit their own basic profile information.

**Steps**: No setup needed — this is built in.

Every user can automatically:
- View their own complete profile
- Update their own first name, last name, email, and contact number

Every user is automatically prevented from:
- Viewing other users' profiles (unless another policy allows it)
- Changing their own active status
- Assigning roles to themselves
- Changing their own username

This is handled by two global system policies (Self Profile Read and Self Profile Update) that apply to everyone.

### Scenario 3: Read-Only Auditor

**Goal**: Create a user who can view everything in the system but cannot change anything.

**Steps**:
1. Create a role called "Auditor"
2. Create an "allow" policy with all "view" actions: view user list, view user details, view role list, view role details, view policy list, view policy details. Assign this policy to the Auditor role.
3. Create the user account and assign the "Auditor" role

**Result**: The Auditor can:
- View all users and their profiles
- View all roles and their details
- View all policies and their details

The Auditor cannot:
- Create, update, or delete any user, role, or policy
- Assign roles or policies

This is useful for compliance officers, external auditors, or anyone who needs visibility without the ability to make changes.

### Scenario 4: Temporarily Block a User

**Goal**: Immediately prevent a user from accessing the system, with the ability to restore access later.

**Steps**:
1. Update the user's profile: set their active status to inactive
2. The built-in "Deny Inactive Users" policy (priority 9999) immediately blocks all their actions
3. The user's current session tokens become effectively useless — every request will be denied

**To restore access**:
1. Update the user's profile: set their active status back to active
2. The deny policy no longer applies (its condition checks for inactive status)
3. The user's normal role-based access is restored
4. The user may need to log in again if their tokens have expired

This is useful for:
- Investigating suspicious activity on an account
- Temporary employee leave
- Immediate response to a security concern

### Scenario 5: IP-Based Restriction

**Goal**: Restrict users with a specific role to only access the system from your office network.

**Steps**:
1. Create a "deny" policy with the condition: the request's IP address does not match your office IP or IP range
2. Assign this policy to the role you want to restrict
3. Set a high priority (e.g., 9000) to ensure it is evaluated before allow policies

**Result**: Users with that role can only access the system when connected from the specified IP address or range. Requests from any other location are denied.

**Important note**: Because deny always wins, this restriction cannot be overridden by any allow policy. The only way to bypass it is to remove the deny policy or remove the user from the restricted role.

### Scenario 6: Department Head with Limited User Management

**Goal**: Allow a department head to view user profiles and update certain fields, but not create or delete users.

**Steps**:
1. Create a role called "Department Head"
2. Create an "allow" policy with actions: view user list, view user details, update users. Add field restrictions to limit which fields can be updated (e.g., contact number, department). Assign to the Department Head role.
3. Assign the role to the appropriate users

**Result**: The Department Head can view any user's profile and update only the specific fields you permitted. They cannot create new users, delete users, or modify anything outside the allowed fields.

### Scenario 7: Multiple Roles for One User

**Goal**: A user needs both HR management capabilities and audit capabilities.

**Steps**:
1. Ensure both the "HR Manager" and "Auditor" roles exist with their respective policies (from Scenarios 1 and 3)
2. Assign both roles to the user

**Result**: The user gets the combined access of both roles. They can manage users (from the HR Manager role) and view roles and policies (from the Auditor role). Policies from both roles are evaluated together.

### Scenario 8: Restricting a Specific Action for Everyone

**Goal**: Temporarily prevent anyone (except admins) from creating new user accounts.

**Steps**:
1. Create a global "deny" policy for the "create users" action
2. Add a condition: only apply when the user does NOT have the Admin role (or simply do not assign the policy to the Admin role — instead make it global and rely on the fact that the Admin Full Access policy's allow will be overridden by this deny)

**Important**: Because deny always wins, this will block user creation for ALL roles, including Admin, if the deny policy is global with no conditions. To exempt Admin, either:
- Make the policy non-global and assign it to all roles except Admin
- Add a condition that excludes admin users

---

## 8. Security Considerations

The system incorporates multiple layers of security to protect your organization's data and operations.

### Password Security

- Passwords must be at least 8 characters long
- Passwords must include at least one uppercase letter and at least one number
- Passwords are never stored in plain text — they are encrypted using a one-way hashing algorithm before storage
- Even system administrators cannot see or retrieve a user's password
- If a user forgets their password, a new one must be set — the old one cannot be recovered

### Token Security

- Access tokens are short-lived (15 minutes) to minimize the window of vulnerability if a token is compromised
- Refresh tokens are automatically rotated — each time one is used, it is replaced with a new one, invalidating the old one
- Logging out immediately invalidates the user's refresh token
- Tokens are cryptographically signed, preventing tampering

### Rate Limiting

The system limits how frequently requests can be made to prevent abuse and brute-force attacks:

- **Login attempts**: Limited to 10 per 15-minute window. After this limit, further login attempts are temporarily blocked even with correct credentials.
- **Token refresh**: Limited to prevent token abuse
- **General API access**: Limited to 100 requests per 15-minute window per user for global operations
- **Per-user read operations**: Separate limits for data retrieval
- **Per-user write operations**: Separate, typically stricter limits for data modifications

These limits apply per user or per IP address and reset automatically after the time window passes.

### Account Lockout

- After 5 consecutive wrong password attempts, the account is locked for 15 minutes
- This prevents brute-force password guessing attacks
- The lockout is automatic and resolves on its own after the timeout period
- Successful login resets the failed attempt counter to zero
- The lockout status is visible to administrators investigating access issues

### System Protection

- Built-in roles and policies (marked as "system") cannot be modified or deleted through the API
- This prevents accidental or malicious changes to core security rules
- The Admin Full Access policy and the Deny Inactive Users policy are both protected
- Attempting to modify or delete a system role or policy results in an error

### Audit Trail

- Every authenticated action in the system is logged
- The audit log records: who performed the action, what action was taken, when it occurred, and from what IP address
- Audit logging is "fire and forget" — it does not slow down the user's request
- Audit logs are useful for compliance, security investigations, and understanding system usage patterns

### Soft Delete

- When a user is deleted, they are not permanently removed from the database
- Instead, they are marked as deleted and hidden from normal operations
- Soft-deleted users can be recovered if needed
- This protects against accidental deletions and supports data retention requirements

### Defense in Depth

The system uses multiple overlapping security measures:

1. **Authentication**: Verifies identity through username/password and tokens
2. **Authorization**: Verifies permissions through the ABAC policy engine
3. **Rate limiting**: Prevents abuse and brute-force attacks
4. **Account lockout**: Blocks compromised or attacked accounts
5. **Input validation**: Rejects malformed or malicious input before processing
6. **Security headers**: Protects against common web vulnerabilities (cross-site scripting, clickjacking, etc.)
7. **Request size limits**: Prevents oversized payloads from affecting system stability
8. **CORS restrictions**: Controls which websites can interact with the system

---

## 9. Troubleshooting

When something is not working as expected, use this section to diagnose common issues.

### "Permission denied" or "Forbidden"

**What it means**: The user is authenticated (logged in) but does not have permission to perform the requested action.

**Things to check**:

1. **Does the user have any roles?** A user without roles only has access granted by global policies (self-profile viewing and editing). Assign at least one role with appropriate policies.

2. **Does the role have a policy allowing this action?** Roles do not grant access by themselves — they need policies. Check the policies assigned to the user's roles and verify that the specific action is included.

3. **Is there a deny policy blocking this action?** Remember that deny always wins. Even if an allow policy exists, a matching deny policy will block the action. Check for:
   - Global deny policies that might apply to everyone
   - Role-specific deny policies on any of the user's roles
   - Condition-based deny policies (like IP restrictions) that might be triggering

4. **Are the policy conditions met?** If the allow policy has conditions (like "self only"), verify that the conditions are satisfied for the specific request. A user with a "self only" policy cannot access another user's profile with that policy.

5. **Are field restrictions too narrow?** If the user can perform the action but is not seeing expected data, the policy's field restrictions may be limiting what is returned. Check the policy's field list.

### "Account locked"

**What it means**: The user entered the wrong password too many times (5 attempts) and the account is temporarily locked.

**What to do**:

1. **Wait 15 minutes** — the lockout resolves automatically after the timeout period
2. **Verify the user is using the correct credentials** — they may be using an old password or the wrong username
3. **After the lockout expires**, the user can try again. A successful login resets the counter to zero.

**Note**: There is no manual unlock action. The lockout is time-based and resolves on its own. If an administrator suspects the lockout is due to a security attack rather than user error, they should investigate the account and consider deactivating it temporarily.

### "Token expired"

**What it means**: The user's access token has expired. This is normal behavior — tokens expire every 15 minutes.

**What typically happens**: The system automatically refreshes the token using the refresh token. The user should not normally see this error.

**If the error persists**:

1. **The refresh token may have also expired** — this happens after 7 days of inactivity. The user needs to log in again with their username and password.
2. **The user may have been logged out** — if the refresh token was invalidated (by logout or by being used elsewhere), the user needs to log in again.
3. **The user's account may have been deactivated** — even with valid tokens, an inactive user will be blocked by the Deny Inactive Users policy. Check the user's active status.

### "No roles assigned"

**What it means**: The user has no roles, which means they have no role-based policies.

**What to do**:

1. **Assign at least one role** to the user that has policies matching the actions they need to perform
2. **Verify the role has policies** — an empty role (no policies attached) provides no access
3. **Remember global policies still apply** — even without roles, the user can view and edit their own profile through the built-in global policies

### "User not found"

**What it means**: The requested user account does not exist in the system, or has been deleted.

**Things to check**:

1. **Verify the user ID or username** — there may be a typo
2. **The user may have been deleted** — soft-deleted users do not appear in normal searches. An administrator may need to check for deleted records.
3. **The user may never have been created** — confirm that the user account was set up

### "Validation error"

**What it means**: The data provided in the request does not meet the system's requirements.

**Common causes**:

1. **Missing required fields** — all required fields must be provided (e.g., first name, last name, username, email, password when creating a user)
2. **Invalid email format** — the email address must be in a valid format
3. **Password too weak** — passwords must be at least 8 characters with an uppercase letter and a number
4. **Duplicate username or email** — usernames and email addresses must be unique across all users
5. **Invalid role or policy ID** — when assigning roles or policies, the referenced IDs must exist in the system

### "Rate limit exceeded"

**What it means**: The user or IP address has made too many requests in a short period.

**What to do**:

1. **Wait for the rate limit window to reset** — typically 15 minutes
2. **If this happens frequently**, the rate limits may need adjustment for the user's workflow, or the user may be making unnecessary repeated requests
3. **For login rate limits specifically** — this is separate from account lockout. The user may be able to log in (correct password) but is being rate-limited on the login endpoint itself

### General Diagnostic Steps

When troubleshooting any access issue:

1. **Identify the user** — what is their username and which roles do they have?
2. **Identify the action** — what specifically are they trying to do?
3. **View their effective policies** — use the "view user policies" feature to see all policies that apply to them
4. **Check for deny policies** — deny always wins. Look for any deny policies that might be blocking the action
5. **Check conditions** — are there conditions on the relevant policies that might not be met?
6. **Check the user's active status** — is the account active? An inactive account is blocked from everything.
7. **Check the audit log** — the audit trail may show what happened and why the request was rejected
