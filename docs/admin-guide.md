# Payroll System Administrator Guide

This document is written for administrators and stakeholders who need to understand
how the payroll system's access control works, how to manage users and roles, and
how to configure policies. No technical background is required.

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Understanding Roles](#2-understanding-roles)
3. [Understanding Policies](#3-understanding-policies)
4. [Managing Users](#4-managing-users)
5. [Common Scenarios (Step-by-Step Guides)](#5-common-scenarios-step-by-step-guides)
6. [Security Considerations](#6-security-considerations)
7. [Troubleshooting](#7-troubleshooting)

---

## 1. Introduction

### 1.1 What This System Does

The payroll backend manages your organization's users, their roles, and
fine-grained access policies. It controls who can see or change what data,
down to individual fields on a user's profile.

Rather than simple role-based permissions (for example, "admins can do
everything"), this system uses **attribute-based access control**. Think of
it like a building security system: instead of just checking whether someone
has a master key, it can check who they are, where they are coming from,
what they are trying to access, and under what circumstances. This lets you
create rules based on any combination of user attributes, request details,
and target resource properties.

For example, you could create a rule that says: "HR Managers can edit
employee profiles, but only the name, email, and phone number fields, and
only during business hours." That level of precision is what sets this system
apart from simpler permission models.

---

### 1.2 Key Terminology

Before diving in, familiarize yourself with these terms. Each one is
explained in plain language.

| Term | Definition |
|------|-----------|
| **User** | A person with an account in the system. Each user has a name, email, username, and password. |
| **Role** | A label assigned to a user (e.g., "Admin", "HR Manager", "Employee"). Roles do not grant permissions by themselves -- policies must be attached to roles. Think of it as a name badge that identifies your job function. |
| **Policy** | A rule that defines who is allowed or denied to do something, under what circumstances. Each policy specifies an effect (allow or deny), which actions it applies to, optional conditions, and optional field restrictions. |
| **Action** | A specific operation that can be performed (e.g., "view all users", "edit a user", "delete a role"). There are 19 actions in the system, organized by resource. |
| **Condition** | An optional filter on a policy (e.g., "only when the target user is yourself"). Conditions make policies context-aware, so the same policy can behave differently depending on the situation. |
| **Field Restriction** | A list of specific data fields a policy allows access to (e.g., "can only edit first name, last name, and email" -- not password or active status). |
| **Priority** | A number that determines which policies are evaluated first. Higher number means higher priority. |
| **Global Policy** | A policy that applies to all users, regardless of their roles. Useful for rules that should affect everyone. |
| **System Policy** | A built-in policy that cannot be modified or deleted. System policies protect core security rules from accidental changes. |
| **Access Token** | A short-lived credential (15 minutes) that proves you are logged in. It is sent with every request you make. |
| **Refresh Token** | A longer-lived credential (7 days) used to get a new access token without logging in again. It is automatically used behind the scenes. |

---

### 1.3 How Authentication and Authorization Work Together

Authentication and authorization are two separate steps that happen every
time someone uses the system. Here is how they work together, described as
an analogy:

**Authentication** is like showing your ID at the front desk of a building.
It answers the question: "Who are you?"

**Authorization** is like the security guard checking your badge against the
access list for each door. It answers the question: "Are you allowed to go
through this door?"

Here is the step-by-step flow:

1. **You log in** with your username and password.
2. **The system verifies your credentials** and, if they are correct,
   returns two tokens: a short-lived access token and a longer-lived
   refresh token.
3. **Every subsequent request** you make includes the access token to prove
   your identity. This is like wearing a visitor badge inside the building.
4. **For each request**, the system looks up your roles, finds all
   applicable policies (both role-specific and global), and evaluates them
   to decide whether to allow or deny the action.
5. **If allowed**, the system may also restrict which data fields you can
   see or modify. For example, you might be allowed to view a user's
   profile but only see their name and email -- not their salary information.
6. **If the access token expires** (after 15 minutes), the system
   automatically uses the refresh token to issue a new access token,
   without requiring you to log in again.
7. **If the refresh token also expires** (after 7 days of inactivity), you
   need to log in again with your username and password.

This two-layer approach ensures that even if someone intercepts a token,
it becomes useless within minutes.

---

## 2. Understanding Roles

### 2.1 What Roles Are

Roles are labels you assign to users. Each role has three parts:

- **Name**: A human-readable label (e.g., "HR Manager")
- **Slug**: A URL-friendly identifier -- lowercase, words separated by
  hyphens, no spaces (e.g., "hr-manager")
- **Description** (optional): A sentence explaining what this role is for

By themselves, roles do not grant any permissions. Think of a role as a
name badge at a conference. The badge identifies who you are and what group
you belong to, but the actual doors you can open depend on the access rules
(policies) associated with that badge.

This separation is intentional. It means you can:

- Create a role before deciding exactly what permissions it should have
- Change permissions without changing role assignments
- Assign the same policy to multiple roles
- Give one role very broad access and another very narrow access

---

### 2.2 The Built-in Admin Role

The system ships with one built-in role called **"Admin"**. This role has
several special properties:

- It is marked as a **system role**, meaning it cannot be deleted or renamed
- It comes with a policy called **"Superadmin Full Access"** that grants
  unrestricted access to every action in the system
- An initial admin user is created during system setup, using the default
  admin password configured by your system administrator

The Admin role is your "break glass" account. Even if you misconfigure
other roles and policies, the Admin role always retains full access, ensuring
you can never lock yourself out of the system entirely.

**Important**: Because the Admin role has unrestricted access, assign it
only to trusted individuals. For day-to-day operations, create more
limited roles.

---

### 2.3 How to Create a New Role

Follow these steps to create a new role:

1. **Choose a descriptive name** that reflects a real job function in your
   organization. Good examples:
   - "HR Manager"
   - "Finance Team"
   - "Department Lead"
   - "Auditor"
   - "Employee"

2. **Create a slug** from the name. The slug is a simplified version of the
   name used internally:
   - Lowercase all letters
   - Replace spaces with hyphens
   - Remove special characters
   - Example: "HR Manager" becomes "hr-manager"

3. **Optionally add a description** explaining the role's purpose. This
   helps other administrators understand what the role is for. For example:
   "Manages employee profiles and can view payroll reports."

4. **Submit the request** to create the role.

5. **Attach policies** to the new role. This is critical -- a new role
   starts with zero permissions. Without policies, users assigned to this
   role can only access their own profile (thanks to the built-in global
   policies).

---

### 2.4 How to Assign Policies to a Role

After creating a role, you need to attach one or more policies to give it
actual permissions. Here is how policy assignment works:

1. Identify which policies you want to attach to the role. You can use
   existing policies or create new ones (see Section 3).

2. Provide the policy identifiers you want to assign to the role.

3. **New policies are added alongside any existing ones** -- they
   accumulate, they do not replace. If a role already has Policy A and you
   assign Policy B, the role now has both Policy A and Policy B.

4. To remove a policy from a role, you need to explicitly unassign it.

**Analogy**: Think of policies as keycards. When you give an employee a new
keycard, they keep their existing keycards too. Each keycard opens different
doors, and the employee can use any of them.

---

### 2.5 Recommendations for Role Design

Designing roles well from the start saves significant effort later. Here
are best practices:

**Keep the number of roles small**

- Aim for 5 to 10 roles for most organizations
- Too many roles become difficult to manage and audit
- If you have more than 15 roles, consider consolidating

**Use coarse-grained roles based on job functions**

Good role examples:
- Admin
- Manager
- HR Manager
- Employee
- Viewer / Auditor

Poor role examples (too specific):
- "Can View Users But Not Edit"
- "User Creator Without Delete"
- "Read Only Except Policies"

**Use policies for fine-grained control, not roles**

- Roles should represent who someone is (their job function)
- Policies should represent what they can do (specific permissions)
- Do not create a new role for every unique permission combination

**Name roles after real job functions**

- Use names that non-technical stakeholders understand
- Avoid naming roles after system operations
- A new team member should be able to guess what a role does from its name

**Document your role structure**

- Keep a simple spreadsheet mapping roles to their intended purpose
- Review roles quarterly and remove any that are no longer in use
- When someone asks "what can this person do?", you should be able to
  answer by looking at their role name

---

## 3. Understanding Policies

### 3.1 What Policies Are

A policy is a rule that controls access. Each policy has five key parts:

1. **Effect**: Either "allow" (grants access) or "deny" (blocks access).
   Every policy does one or the other -- never both.

2. **Actions**: The specific operations this policy applies to. You can
   list individual actions or use wildcards to cover groups of actions.

3. **Conditions** (optional): Circumstances that must be true for the
   policy to apply. For example, "only when the user is accessing their
   own profile."

4. **Field Restrictions** (optional): Which data fields the user can
   access. For example, "only first name, last name, and email."

5. **Priority**: A number that determines evaluation order. Higher priority
   means the policy is evaluated first.

**Analogy**: A policy is like a rule posted on a door. It says who can enter
(effect), which doors it applies to (actions), under what conditions
(conditions), and what they can touch inside the room (field restrictions).
The priority determines which rule the security guard checks first.

---

### 3.2 The Allow/Deny System

The system uses a **"deny wins"** approach to resolving conflicts. This is
the most important concept to understand about policies.

Here is how it works:

| Scenario | Result | Explanation |
|----------|--------|-------------|
| A deny policy matches the request | **Denied** | Deny always wins, regardless of any allow policies |
| One or more allow policies match, and no deny policies match | **Allowed** | Access is granted |
| No policies match at all | **Denied** | This is called "implicit deny" -- if no rule explicitly allows it, it is blocked |

**Key takeaways:**

- A deny policy **always** takes precedence over an allow policy, even if
  the allow policy has a higher priority number.
- If you accidentally create conflicting allow and deny policies for the
  same action, the deny will always win.
- If a user has no policies at all (no role-specific policies and no
  matching global policies), they are denied everything.
- The only exception is the built-in global policies that allow self-profile
  access -- these apply to everyone automatically.

**Analogy**: Think of it like a nightclub with a guest list and a banned
list. Even if someone's name is on the guest list (allow), if they are also
on the banned list (deny), they are not getting in. And if they are on
neither list, they are also not getting in (implicit deny).

---

### 3.3 Actions Explained

There are **19 actions** organized into three resource groups. Each action
represents one specific operation a user can perform.

#### User Actions (7 actions)

| Action | What It Allows |
|--------|---------------|
| View user list | See all users displayed as a list, with basic information for each |
| View single user | See the full details of one specific user's profile |
| Create user | Add a new user account to the system |
| Edit user | Modify a user's profile information (name, email, phone, etc.) |
| Delete user | Remove a user account (this is a soft delete -- the data is retained internally but the account becomes inaccessible) |
| Assign roles to user | Change which roles a user has assigned to them |
| View user's policies | See which policies apply to a specific user, helping you understand what they can and cannot do |

#### Role Actions (6 actions)

| Action | What It Allows |
|--------|---------------|
| View role list | See all roles that exist in the system |
| View single role | See the full details of one specific role |
| Create role | Add a new role to the system |
| Edit role | Modify a role's name, slug, or description |
| Delete role | Remove a role from the system |
| Assign policies to role | Attach policies to a role or change which policies are assigned |

#### Policy Actions (6 actions)

| Action | What It Allows |
|--------|---------------|
| View policy list | See all policies that exist in the system |
| View policy schema | See the full list of available actions, conditions, and presets that can be used when creating policies |
| View single policy | See the full details of one specific policy |
| Create policy | Add a new policy rule to the system |
| Edit policy | Modify an existing policy's rules, conditions, or field restrictions |
| Delete policy | Remove a policy from the system |

#### Wildcards (Shortcuts for Multiple Actions)

Instead of listing every individual action, you can use wildcards to cover
groups of actions at once. This saves time and makes policies easier to
manage.

| Wildcard Type | What It Does | Example |
|--------------|-------------|---------|
| **Match everything** | Grants access to all 19 actions across all resources | Used by the Superadmin Full Access policy |
| **Resource wildcard** | Grants access to all actions for one resource | "All user actions" covers all 7 user actions |
| **Operation wildcard** | Grants access to one type of operation across all resources | "All view actions" covers the view/list actions for users, roles, and policies |

**Recommendation**: Use wildcards carefully. The "match everything" wildcard
is appropriate only for administrator-level roles. For most roles, list
the specific actions they need.

---

### 3.4 Conditions Explained

Conditions are optional filters that make policies context-aware. Without
conditions, a policy applies in all circumstances. With conditions, a policy
only applies when specific criteria are met.

**How conditions work:**

- Each condition checks one specific attribute against a value
- A policy can have multiple conditions
- **All conditions must be true** for the policy to apply (they use AND
  logic, not OR logic)
- If any single condition is false, the entire policy is skipped

#### Available Attributes to Check

These are the pieces of information that conditions can inspect:

| Attribute | What It Represents | Example Use |
|-----------|-------------------|-------------|
| Current user's ID | The unique identifier of the person making the request | "Only allow access when viewing your own profile" |
| Current user's active status | Whether the requesting person's account is currently active | "Block all actions for inactive users" |
| Target resource ID | The unique identifier of the user, role, or policy being accessed | "Only allow editing of a specific resource" |
| Client network address | The network address from which the request originates | "Only allow access from the office network" |
| Request method | Whether this is a view, create, edit, or delete operation | "Allow viewing but not editing" |
| Request timestamp | When the request was made | "Only allow access during business hours" |

#### Available Comparisons

Each condition compares an attribute against a value using one of these
comparison types:

| Comparison | Meaning | Example |
|-----------|---------|---------|
| Equals | The attribute must exactly match the specified value | User's active status equals "true" |
| Not equals | The attribute must not match the specified value | Network address not equals "blocked address" |
| Greater than | The attribute must be larger than the specified value (for numbers) | Login attempts greater than 5 |
| Greater than or equal | The attribute must be at least the specified value | Priority greater than or equal to 100 |
| Less than | The attribute must be smaller than the specified value | Failed attempts less than 3 |
| Less than or equal | The attribute must be at most the specified value | Priority less than or equal to 500 |
| Is in list | The attribute must be one of several specified values | Network address is in list of approved addresses |
| Not in list | The attribute must not be any of the specified values | Role not in list of restricted roles |
| Exists | The attribute must be present (regardless of its value) | Phone number exists |
| Does not exist | The attribute must be absent | Secondary email does not exist |
| Matches pattern | The attribute must match a text pattern | Email matches pattern for your company domain |

#### Condition Presets (Shortcuts)

Building conditions manually can be complex. The system offers three
pre-built condition presets for the most common scenarios:

1. **Self Only**
   - What it does: Only allows access when the target is the user's own
     profile
   - When to use: This is the most commonly used condition. Use it when you
     want users to manage their own data but not anyone else's.
   - How it works: Compares the requesting user's ID with the target
     resource's ID. If they match, the condition is satisfied.

2. **Active Users Only**
   - What it does: Only applies when the user's account is currently active
   - When to use: Typically used with deny policies to block inactive
     accounts from performing any actions.
   - How it works: Checks whether the requesting user's active status is
     set to false. The built-in "Deny Inactive Users" policy uses this
     preset.

3. **Own Resource**
   - What it does: Only allows access when the user owns or created the
     target resource
   - When to use: When you want users to manage resources they created but
     not resources created by others.
   - How it works: Similar to "Self Only" but designed for non-user
     resources.

---

### 3.5 Field Restrictions Explained

Policies can limit which data fields a user can see or edit. This gives you
very precise control over what information is accessible.

**How field restrictions work:**

- **No restriction specified**: The user has access to all fields on the
  resource. This is the default.
- **With restriction**: The user can only access the specific fields listed
  in the policy. Any fields not listed are hidden or blocked.

**Example scenarios:**

| Scenario | Fields Allowed | Fields Hidden |
|----------|---------------|--------------|
| HR Manager editing employee profiles | First name, last name, email, phone number, active status | Role assignments, login history |
| Employee viewing own profile | First name, last name, email, phone number | Active status, role assignments |
| Auditor viewing user data | All fields (no restriction) | None |

**When multiple policies match:**

If a user has multiple allow policies that match the same action, their
field lists are **combined** (merged together). For example:

- Policy A allows access to: first name, last name
- Policy B allows access to: email, phone number
- Combined result: first name, last name, email, phone number

**Special case**: If any matching allow policy has no field restriction at
all, the user gets access to all fields. An unrestricted policy always
"wins" over restricted ones during the merge.

---

### 3.6 Priority Explained

Every policy has a priority number. Higher numbers mean higher priority,
and higher-priority policies are evaluated first.

**Why priority matters:**

Priority determines the order in which policies are checked. This is
especially important for deny policies, because a deny policy stops
evaluation immediately -- no further policies are checked after a deny
match.

**Examples from the default policies:**

| Policy | Priority | Why This Priority |
|--------|----------|------------------|
| Deny Inactive Users | 9999 | Highest priority -- checked before anything else. If a user's account is inactive, they are blocked immediately, and no other policies are evaluated. |
| Superadmin Full Access | 1000 | High priority -- after checking for inactive accounts, the system quickly grants full access to administrators. |
| Self Profile Read | 100 | Standard priority -- allows every user to view their own profile. |
| Self Profile Update | 100 | Standard priority -- allows every user to edit their own basic information. |

**Recommendations for choosing priority values:**

| Priority Range | Suggested Use |
|---------------|--------------|
| 9000 - 9999 | Critical deny policies (security blocks, inactive user checks) |
| 1000 - 2000 | Administrator-level allow policies |
| 500 - 999 | Manager-level policies |
| 100 - 499 | Standard employee policies |
| 1 - 99 | Low-priority, catch-all policies |

**Tip**: Leave gaps between priority numbers so you can insert new policies
later without renumbering existing ones. For example, use 100, 200, 300
instead of 1, 2, 3.

---

### 3.7 Global vs. Role-Specific Policies

Policies can be scoped in two ways:

**Role-Specific Policies**

- Only apply to users who have the associated role assigned
- If a user does not have the role, the policy is invisible to them
- Most policies you create will be role-specific
- Example: "HR User Management" policy attached to the "HR Manager" role

**Global Policies**

- Apply to **all users**, regardless of which roles they have
- Useful for rules that should affect everyone in the organization
- The built-in self-profile policies are global -- every user can view and
  edit their own profile
- Use global policies sparingly. Most access rules should be role-specific.
- Example: "Self Profile Read" is a global policy

**System Policies**

System policies are a special category. They can be either global or
role-specific, but they share one critical property: **they cannot be
modified or deleted** through any interface.

The four built-in policies are all system policies. This protection exists
to prevent accidental security lockouts. Even if an administrator
accidentally deletes all custom policies, the system policies remain in
place, ensuring:

- The Admin role retains full access
- All users can still view and edit their own profiles
- Inactive users remain blocked

---

### 3.8 The Four Default Policies

The system comes pre-configured with four policies that cover essential
access control needs. These are all system policies and cannot be modified
or deleted.

#### Policy 1: Superadmin Full Access

| Property | Value |
|----------|-------|
| Priority | 1000 |
| Effect | Allow |
| Scope | Admin role only |
| Actions | All actions (everything wildcard) |
| Conditions | None |
| Field Restrictions | None (full access to all fields) |

**Purpose**: Grants the Admin role complete, unrestricted access to every
action and every field in the system. This is the "master key" policy.

---

#### Policy 2: Self Profile Read

| Property | Value |
|----------|-------|
| Priority | 100 |
| Effect | Allow |
| Scope | Global (all users) |
| Actions | View single user, View user's policies |
| Conditions | Self Only (the target must be the user's own profile) |
| Field Restrictions | None (can see all fields on their own profile) |

**Purpose**: Allows every user to view their own profile and see which
policies apply to them. This ensures no user is completely locked out of
seeing their own information.

---

#### Policy 3: Self Profile Update

| Property | Value |
|----------|-------|
| Priority | 100 |
| Effect | Allow |
| Scope | Global (all users) |
| Actions | Edit user |
| Conditions | Self Only (the target must be the user's own profile) |
| Field Restrictions | First name, last name, email, phone number |

**Purpose**: Allows every user to edit basic information on their own
profile. Note the field restriction -- users can change their name, email,
and phone number, but they cannot change their own active status or role
assignments. This prevents users from granting themselves additional
permissions.

---

#### Policy 4: Deny Inactive Users

| Property | Value |
|----------|-------|
| Priority | 9999 |
| Effect | Deny |
| Scope | Global (all users) |
| Actions | All actions (everything wildcard) |
| Conditions | Active Users Only (user's active status is false) |
| Field Restrictions | Not applicable (deny policy) |

**Purpose**: Immediately blocks all actions for any user whose account is
marked as inactive. Because this policy has the highest priority (9999),
it is evaluated before any other policy. If a user is inactive, they are
denied immediately, and no further policies are checked. This is the
system's primary mechanism for disabling accounts.

---

## 4. Managing Users

### 4.1 Creating Users

To create a new user account, you need to provide the following
information:

**Required fields:**

| Field | Requirements |
|-------|-------------|
| First name | Must be provided |
| Last name | Must be provided |
| Username | Must be unique across all users |
| Email | Must be a valid email address, must be unique |
| Password | At least 8 characters, at least one uppercase letter (A-Z), at least one number (0-9) |

**Optional fields:**

| Field | Default |
|-------|---------|
| Phone number | None |
| Roles | No roles assigned (user can only access their own profile) |
| Active status | Active (set to inactive to create a disabled account) |

**Password requirements explained:**

The password rules are designed to ensure a minimum level of security:

- **At least 8 characters**: Short passwords are easily guessed
- **At least one uppercase letter (A-Z)**: Adds complexity
- **At least one number (0-9)**: Further increases complexity

Examples of valid passwords: "Secure123", "MyPayroll1", "Welcome2024"

Examples of invalid passwords: "password" (no uppercase, no number),
"SHORT1" (too short), "alllowercase1" (no uppercase)

---

### 4.2 Assigning Roles to Users

To grant a user permissions beyond self-profile access, assign them one
or more roles.

**How to assign roles:**

1. Identify the user you want to modify
2. Provide the identifiers of the roles you want to assign
3. Submit the update

**How permissions are calculated:**

A user's effective permissions come from three sources, combined together:

1. **Global policies**: Apply to everyone (e.g., self-profile access)
2. **Role-specific policies**: Come from the policies attached to each of
   the user's assigned roles
3. **Deny policies**: Override any allow policies from the above sources

If a user has multiple roles, the permissions from all roles are combined.
For example, if Role A allows viewing users and Role B allows editing
users, the user can both view and edit users.

**Important**: Removing a role from a user immediately revokes the
permissions that came from that role's policies.

---

### 4.3 Deactivating vs. Deleting Users

There are two ways to remove a user's access. Choose the right approach
based on your situation.

#### Option 1: Deactivate (Recommended for Most Cases)

**How it works:**

1. Edit the user's profile and set their active status to inactive
2. The built-in "Deny Inactive Users" policy (priority 9999) immediately
   blocks all their actions
3. The user's account remains in the system with all data intact
4. To restore access later, simply set their active status back to active

**Best for:**

- Employees on leave
- Temporary access suspension during investigations
- Role transitions (deactivate, change roles, reactivate)
- Any situation where access may need to be restored

#### Option 2: Delete

**How it works:**

1. Delete the user account
2. The system performs a "soft delete" -- the user's data is retained
   internally but the account becomes inaccessible
3. The user cannot log in or appear in user listings
4. This is harder to reverse than deactivation

**Best for:**

- Permanent departures from the organization
- Accounts created in error
- Situations where the account should not appear in any listings

#### Comparison Table

| Aspect | Deactivate | Delete |
|--------|-----------|--------|
| User data retained | Yes | Yes (soft delete) |
| Appears in user listings | Yes (marked as inactive) | No |
| Can be easily reversed | Yes (toggle active status) | More difficult |
| User can log in | No | No |
| Immediate effect | Yes | Yes |
| Recommended for temporary removal | Yes | No |
| Recommended for permanent removal | No | Yes |

---

### 4.4 Viewing a User's Effective Policies

To understand exactly what a specific user can and cannot do, use the
"view user's policies" feature. This is an essential tool for
troubleshooting access issues and auditing permissions.

**What you see:**

The system returns all policies that affect the specified user, including:

- Policies from each of the user's assigned roles
- Global policies that apply to all users
- Both allow and deny policies

**How to use this information:**

1. Look at the deny policies first -- these override everything else
2. Check the allow policies and their actions -- these define what the user
   can do
3. Check for field restrictions -- these limit which data the user can
   access
4. Look at conditions -- these may further limit when policies apply

**Example interpretation:**

If you see that a user has:

- "Superadmin Full Access" (allow, all actions, no conditions): This user
  can do everything
- "Self Profile Read" (allow, view own profile, self-only condition): This
  user can view their own profile
- "Deny Inactive Users" (deny, all actions, active-users-only condition):
  If this user's account becomes inactive, they will be locked out

---

## 5. Common Scenarios (Step-by-Step Guides)

### 5.1 Creating an HR Manager Role

**Goal**: Allow an HR Manager to view and edit employee profiles, but not
delete accounts or change role assignments.

**Steps:**

1. **Create the role**
   - Name: "HR Manager"
   - Slug: "hr-manager"
   - Description: "Can view and edit employee profiles with limited field
     access"

2. **Create a new policy**
   - Name: "HR User Management"
   - Effect: Allow
   - Actions: View user list, View single user, Edit user
   - Field restrictions: First name, last name, email, phone number,
     active status
   - Priority: 50
   - Note: By restricting fields, the HR Manager can update basic profile
     information and toggle active status, but cannot change role
     assignments

3. **Assign the policy to the HR Manager role**

4. **Assign the HR Manager role to the relevant users**

**Result**: Users with the HR Manager role can:

- See the list of all users
- View any user's profile (but only the allowed fields)
- Edit any user's basic profile information and active status
- View and edit their own profile (via built-in global policies)

They **cannot**:

- Create new user accounts
- Delete user accounts
- Change anyone's role assignments
- View, create, edit, or delete roles or policies

---

### 5.2 Restricting an Employee to Self-Access Only

**Goal**: Regular employees should only be able to see and edit their own
profile. They should not have access to anyone else's data.

**Steps:**

1. **Create the role**
   - Name: "Employee"
   - Slug: "employee"
   - Description: "Standard employee with self-access only"

2. **No additional policies needed.** The two built-in global policies
   already provide self-access to every user:
   - "Self Profile Read" allows viewing their own profile
   - "Self Profile Update" allows editing their own first name, last name,
     email, and phone number

3. **Assign the Employee role to the user.** Even though the role has no
   additional policies, it serves as a label for organizational clarity.

**Result**: Users with only the Employee role can:

- View their own profile
- Edit their own first name, last name, email, and phone number
- See which policies apply to them

They **cannot**:

- View any other user's profile
- Access the user list
- Access roles or policies
- Change their own active status or role assignments

---

### 5.3 Creating a Read-Only Auditor Role

**Goal**: An auditor needs to view all data across the system (users,
roles, and policies) but must not be able to make any changes.

**Steps:**

1. **Create the role**
   - Name: "Auditor"
   - Slug: "auditor"
   - Description: "Read-only access to all system data for audit purposes"

2. **Create a new policy**
   - Name: "Read-Only Access"
   - Effect: Allow
   - Actions: Use the "all view actions" wildcard to grant read access
     to users, roles, and policies
   - No conditions (can view all resources, not just their own)
   - No field restrictions (can see all fields)
   - Priority: 50

3. **Assign the policy to the Auditor role**

**Result**: Users with the Auditor role can:

- View the list of all users and see individual user profiles
- View all roles and their details
- View all policies and their details
- View the policy schema (available actions and conditions)

They **cannot**:

- Create, edit, or delete any users, roles, or policies
- Change role assignments or policy assignments

---

### 5.4 Blocking a Specific User Temporarily

**Goal**: Immediately revoke all access for a specific user without
deleting their account. This might be needed during an investigation or
when an employee is on administrative leave.

**Steps:**

1. **Edit the user's profile** and set their active status to inactive

2. **The block takes effect immediately.** The built-in "Deny Inactive
   Users" policy has the highest priority (9999) and automatically blocks
   all actions for inactive users.

3. **To restore access later**: Edit the user's profile and set their
   active status back to active. All their previous roles and permissions
   are restored instantly.

**Why this works**: The "Deny Inactive Users" policy is:

- Global (applies to all users)
- Priority 9999 (evaluated before any other policy)
- A deny policy (overrides all allow policies)

This means no matter what other allow policies the user has, the deny
policy will block them as long as their account is inactive.

---

### 5.5 Restricting Access by Network Address

**Goal**: Only allow access to the system from your office network. Requests
from other locations should be blocked.

**Steps:**

1. **Create a deny policy**
   - Name: "Deny Non-Office Access"
   - Effect: Deny
   - Actions: Use the "match everything" wildcard
   - Condition: Client network address does not equal your office address
   - Priority: 500
   - Scope: Global (applies to all users)

2. **This blocks all access from outside your office.** Any request from a
   different network address will be denied immediately.

**Variations:**

- **Exclude administrators**: Instead of making the policy global, make it
  role-specific and assign it only to non-admin roles. This way,
  administrators can still access the system from anywhere.

- **Allow multiple locations**: Use the "not in list" comparison instead of
  "not equals" and specify multiple approved network addresses.

- **Apply only to sensitive operations**: Instead of the "match everything"
  wildcard, list only the sensitive actions (like deleting users or
  changing policies).

---

### 5.6 Creating a Department Manager Who Can Only Manage Their Team

**Goal**: A department manager should be able to view and edit users but
only with limited field access, and should be able to view (but not change)
roles and policies.

**Steps:**

1. **Create the role**
   - Name: "Department Manager"
   - Slug: "department-manager"

2. **Create Policy A: "Manager User Access"**
   - Effect: Allow
   - Actions: View user list, View single user, Edit user
   - Field restrictions: First name, last name, email, phone number
   - Priority: 75

3. **Create Policy B: "Manager Read Roles and Policies"**
   - Effect: Allow
   - Actions: View role list, View single role, View policy list,
     View single policy
   - No field restrictions
   - Priority: 75

4. **Assign both policies to the Department Manager role**

**Result**: Department Managers can view user profiles and edit basic
information, and they can see (but not modify) the system's roles and
policies. This gives them enough visibility to understand the access
control structure without being able to change it.

---

## 6. Security Considerations

### 6.1 Password Policies

The system enforces the following password requirements:

| Requirement | Detail |
|-------------|--------|
| Minimum length | 8 characters |
| Uppercase letters | At least one (A-Z) |
| Numbers | At least one (0-9) |
| Account lockout threshold | 5 consecutive failed attempts |
| Lockout duration | 15 minutes |
| Lockout reset | Counter resets on successful login |

**How account lockout works:**

1. A user enters an incorrect password
2. The system records the failed attempt
3. After 5 consecutive failures, the account is locked
4. During the 15-minute lockout period, even correct passwords are rejected
5. After the lockout expires, the user can try again
6. A successful login resets the failure counter to zero

**Recommendation**: Before initial system setup, ensure the default admin
password is set to a strong value. The admin account is the most important
account to protect since it has unrestricted access.

---

### 6.2 Token Security

The system uses a two-token approach for security. Here is how each token
works and why.

**Access Tokens**

- Expire after **15 minutes**
- Included with every request to prove your identity
- Short lifespan means that if a token is intercepted, it becomes useless
  quickly
- When an access token expires, the system automatically requests a new
  one using the refresh token

**Refresh Tokens**

- Expire after **7 days**
- Used only to obtain new access tokens
- **Rotated on every use**: Each time a refresh token is used, it is
  replaced with a brand-new token. The old token becomes invalid.
- This rotation is a critical security feature

**Stolen Token Detection**

The system has a built-in mechanism to detect potential token theft:

1. When you use a refresh token, the system issues a new one and
   invalidates the old one
2. If the system detects that an old (already-used) refresh token is being
   presented again, it assumes the token may have been stolen
3. In response, the system immediately **revokes all tokens for that user**
4. The user (and the potential attacker) are both forced to log in again
   with the username and password

This means that even if an attacker manages to steal a refresh token, using
it will trigger a security response that protects the account.

---

### 6.3 Rate Limiting

The system limits how many requests can be made within a given time window.
This prevents abuse, brute-force attacks, and accidental overload.

| Category | Limit | Time Window | Purpose |
|----------|-------|-------------|---------|
| Login attempts | 10 requests | 15 minutes | Prevents brute-force password guessing |
| Data viewing | 60 requests | 1 minute | Prevents excessive data scraping |
| Data changes | 20 requests | 1 minute | Prevents rapid unauthorized modifications |
| Role and policy assignments | 5 requests | 1 minute | Prevents rapid privilege escalation attempts |
| Overall requests | 100 requests | 15 minutes | General protection against abuse |

**What happens when a limit is reached:**

- The request is rejected with a message indicating the limit has been
  exceeded
- The user must wait until the time window resets before trying again
- Rate limits apply per client, so one user hitting a limit does not
  affect other users

---

### 6.4 System Policy Protection

The four default policies and the Admin role are marked as **system
entities**. They receive special protection:

- They **cannot be modified** through any interface
- They **cannot be deleted** through any interface
- They are always present and always active

**Why this matters:**

This protection prevents accidental lockout. Consider this scenario without
protection:

1. An administrator accidentally deletes all policies
2. Now no one -- including the administrator -- has permission to do anything
3. The system is effectively locked and requires manual intervention to fix

With system policy protection, this cannot happen:

1. Even if an administrator deletes all custom policies, the system
   policies remain
2. The Admin role still has "Superadmin Full Access"
3. All users can still view and edit their own profiles
4. The administrator can log in and recreate any missing custom policies

---

### 6.5 Audit Logging

Every significant action in the system is automatically recorded for
accountability and compliance purposes.

**What is logged:**

| Event | Details Recorded |
|-------|-----------------|
| Login | Who logged in, when, from what network address |
| Logout | Who logged out and when |
| Failed login attempt | Which account was targeted, from where |
| User creation | Who created the account, details of the new user |
| Profile update | Who changed what, old and new values |
| User deletion | Who deleted the account and when |
| Role assignment | Who assigned which role to whom |
| Policy changes | Who created, modified, or deleted which policy |

**Each log entry includes:**

- **Who**: The user who performed the action
- **What**: The specific action taken
- **Which**: The resource that was affected
- **When**: The timestamp of the action
- **Where**: The network address of the client

**Recommendations for audit log review:**

- Review logs at least weekly for unusual activity
- Pay special attention to: failed login attempts (may indicate an attack),
  policy changes (may indicate privilege escalation), and role assignment
  changes
- Keep logs for at least 90 days for compliance purposes

---

## 7. Troubleshooting

### 7.1 "You do not have permission to perform this action"

This is the most common error message. It means the authorization system
evaluated the user's policies and denied the request.

**Troubleshooting steps:**

1. **Does the user have a role assigned?**
   - Users without roles can only access their own profile
   - Check the user's profile to see their assigned roles

2. **Does the role have appropriate policies?**
   - A role with no policies grants no permissions
   - Check which policies are attached to the user's role(s)

3. **Do the policies include the right actions?**
   - The policy must explicitly list the action the user is trying to
     perform
   - Check that the action names match what the user needs

4. **Is there a deny policy blocking the action?**
   - Deny policies always override allow policies
   - Check for any deny policies that might match the user's request

5. **Are there conditions that are not being met?**
   - A policy with conditions only applies when all conditions are true
   - The "Self Only" condition requires the user to be accessing their
     own profile

6. **Use the "view user's policies" feature**
   - This shows exactly which policies apply to the user
   - Compare the policies against the action the user is trying to perform

**Common causes and solutions:**

| Cause | Solution |
|-------|----------|
| User has no role | Assign an appropriate role |
| Role has no policies | Create and attach a policy with the needed actions |
| A deny policy is blocking access | Review deny policies; adjust priority or conditions |
| Policy has conditions the user does not meet | Adjust conditions or create a separate policy without conditions |
| Policy has field restrictions | Add the needed fields to the policy's field list |

---

### 7.2 "Account locked"

This means the user has exceeded the maximum number of failed login
attempts (5 attempts in a row).

**What happens:**

- The account is automatically locked for 15 minutes
- Even correct passwords will be rejected during the lockout period
- The lockout counter resets after a successful login

**Resolution options:**

| Option | How | When to Use |
|--------|-----|-------------|
| Wait | The lockout expires automatically after 15 minutes | Standard approach for most users |
| Admin reset | An administrator can unlock the account manually | Urgent access needed, or the user cannot remember their password |

**Preventing future lockouts:**

- Ensure the user is entering the correct password
- Check that the keyboard's caps lock is not accidentally enabled
- If the user frequently forgets their password, consider a password reset

---

### 7.3 "Token expired"

This means the user's access credential has expired and needs to be
renewed.

**Understanding token expiration:**

| Token | Lifespan | What Happens When It Expires |
|-------|----------|------------------------------|
| Access token | 15 minutes | The application should automatically use the refresh token to get a new access token. The user typically does not notice this. |
| Refresh token | 7 days | The user must log in again with their username and password. This happens after 7 days of complete inactivity. |

**If the user keeps seeing this error:**

1. **The application may not be handling token refresh correctly.** The
   application should automatically request a new access token when the
   current one expires. If this is not happening, it may be a problem with
   the application rather than the user's account.

2. **The refresh token may have expired.** If the user has not used the
   system for more than 7 days, both tokens have expired. The solution is
   simply to log in again.

3. **The refresh token may have been revoked.** If the system detected
   potential token theft (see Section 6.2), all tokens for the user were
   revoked. The user needs to log in again with their username and
   password.

---

### 7.4 "User not found"

This means the system cannot locate the specified user account.

**Possible causes:**

- The user account has been deleted (soft-deleted accounts do not appear
  in normal lookups)
- The user identifier is incorrect (typo or wrong value)
- The user account was never created

**Resolution:**

- Verify the user identifier is correct
- Check if the user account was recently deleted
- If the account should exist, create a new one

---

### 7.5 General Troubleshooting Checklist

When an access issue occurs, work through this checklist in order:

1. Is the user's account active? (If not, the "Deny Inactive Users"
   policy is blocking them)
2. Is the user logged in with a valid session? (Check for token
   expiration)
3. Does the user have at least one role assigned?
4. Do the user's roles have policies attached?
5. Do those policies include the specific action the user is trying to
   perform?
6. Are there any deny policies that might be overriding the allow
   policies?
7. Do the policies have conditions that are not being met?
8. Do the policies have field restrictions that might be hiding the data
   the user needs?

If you work through all eight items and the issue persists, the problem
may require investigation by a system administrator with access to the
system logs.

---

## Appendix A: Quick Reference Card

### Role Management Summary

| Task | What You Need |
|------|--------------|
| Create a role | Name, slug, optional description |
| Assign policies to a role | Role identifier, policy identifiers |
| Assign a role to a user | User identifier, role identifiers |
| Delete a role | Role identifier (cannot delete system roles) |

### Policy Management Summary

| Task | What You Need |
|------|--------------|
| Create a policy | Name, effect (allow/deny), actions, optional conditions, optional field restrictions, priority |
| Edit a policy | Policy identifier, updated values (cannot edit system policies) |
| Delete a policy | Policy identifier (cannot delete system policies) |

### User Management Summary

| Task | What You Need |
|------|--------------|
| Create a user | First name, last name, username, email, password |
| Assign roles | User identifier, role identifiers |
| Deactivate a user | Set active status to inactive |
| Reactivate a user | Set active status to active |
| Delete a user | User identifier |

### Key Rules to Remember

1. **Deny always wins** over allow
2. **No matching policy** means denied (implicit deny)
3. **Higher priority** policies are evaluated first
4. **System policies** cannot be modified or deleted
5. **Global policies** apply to all users, regardless of roles
6. **Field restrictions** from multiple policies are combined (merged)
7. **Token refresh** happens automatically; full re-login needed after
   7 days of inactivity

---

*This document covers the payroll system's access control features for
administrators and stakeholders. For questions not covered here, contact
your system administrator.*
