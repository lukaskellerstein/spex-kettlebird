# app-runtime Specification

## Purpose

How the Kettlebird store app starts, stops and keeps its data, so that two
people with no developer can run it and back it up. One process and one data
file.

## Requirements

### Requirement: Start with one command
The store SHALL start with the one command `npm start`, run from the repo
folder, with nothing installed except Node. When it is ready, it SHALL print
the address where the store opens. The default port SHALL be 3000. The `PORT`
setting SHALL change the port.

#### Scenario: Default start
- **GIVEN** a fresh copy of the repo and Node of the needed version
- **WHEN** the owner runs `npm start` with no `npm install` before it
- **THEN** the store prints `Kettlebird is open at http://localhost:3000`
- **AND** that address shows the catalog

#### Scenario: Other port
- **WHEN** the owner runs `npm start` with `PORT=3100`
- **THEN** the store opens at `http://localhost:3100`

#### Scenario: Port in use
- **GIVEN** another program uses port 3000
- **WHEN** the owner runs `npm start`
- **THEN** the store prints a message that names port 3000 and tells how to pick another port with `PORT`
- **AND** the command stops with a non-zero exit code

### Requirement: Node version check
On start, the store SHALL check the Node version. If Node is older than the
needed version, the store SHALL stop with a message that names the needed
version and the version it found.

#### Scenario: Old Node
- **GIVEN** a Node version older than the needed version
- **WHEN** the owner runs `npm start`
- **THEN** the store prints the needed version, the found version, and where to get Node
- **AND** the command stops with a non-zero exit code

### Requirement: Open only on this computer by default
By default, the store SHALL accept connections only from the computer it runs
on. The `HOST` setting SHALL change the network address the store listens on.

#### Scenario: Default listen address
- **WHEN** the owner runs `npm start` with no `HOST` setting
- **THEN** the store answers on `127.0.0.1`
- **AND** it does not answer on the other network addresses of the computer

### Requirement: Stop cleanly
When the owner presses Ctrl+C, the store SHALL finish the requests in progress,
close the data file, print that it stopped, and end.

#### Scenario: Owner stops the store
- **GIVEN** the store runs
- **WHEN** the owner presses Ctrl+C
- **THEN** the store prints `Kettlebird stopped`
- **AND** the process ends with exit code 0

### Requirement: One data file holds all store data
The store SHALL keep all store data, photos and store settings included, in
one data file. The default path SHALL be `data/kettlebird.db` in the repo
folder. The `KETTLEBIRD_DB` setting SHALL change the path. When the store is
stopped, the data file SHALL be the only file it needs.

#### Scenario: Move the data file
- **GIVEN** a stopped store with its data file
- **WHEN** the owner copies only the data file to another copy of the repo
- **AND** starts the store there
- **THEN** the catalog shows the same products, prices, stock and photos

#### Scenario: No side files after stop
- **GIVEN** the store ran and then stopped cleanly
- **WHEN** the owner looks in the folder of the data file
- **THEN** the folder holds the data file and no other file that the store made

### Requirement: First start loads the sample data
When the data file does not exist, the store SHALL create it and fill it from
the seed file in the repo: the products, their photos and the store settings.

#### Scenario: Fresh start
- **GIVEN** no data file exists
- **WHEN** the owner runs `npm start`
- **THEN** the store creates the data file
- **AND** the catalog shows the sample products from the seed file, with their photos

### Requirement: Later starts keep the data
When the data file exists, the store SHALL use it as it is and SHALL NOT load
the seed file again.

#### Scenario: Restart after a change
- **GIVEN** a data file where the stock of "Sencha" was changed to 0
- **WHEN** the owner stops and starts the store
- **THEN** "Sencha" still shows "Out of stock"

### Requirement: Bad seed file stops the first start
If the seed file has an error, the first start SHALL stop with a message that
names the product and the field in error. It SHALL leave no data file behind.
Errors include an unknown kind, a price that is not a whole number of crowns,
a negative stock, and a missing photo file.

#### Scenario: Unknown kind in the seed file
- **GIVEN** no data file exists
- **AND** the seed file has a product "Matcha" with the kind "white"
- **WHEN** the owner runs `npm start`
- **THEN** the store prints a message that names "Matcha" and the field `kind`
- **AND** the command stops with a non-zero exit code
- **AND** no data file exists

### Requirement: Data file version
The data file SHALL carry the version of its layout. On start, the store SHALL
bring an older data file up to the current version and keep its data. If the
data file is newer than the store knows, the store SHALL stop with a message
and SHALL NOT change the file.

#### Scenario: Data file from a newer store
- **GIVEN** a data file with a layout version higher than the store knows
- **WHEN** the owner runs `npm start`
- **THEN** the store prints that the data file is from a newer version of the store
- **AND** the command stops with a non-zero exit code
- **AND** the data file is unchanged

### Requirement: Backup with one command
The command `npm run backup` SHALL write a complete copy of the data file to
the `backups/` folder, named with the date and time, and print its path. It
SHALL work while the store runs. It SHALL NOT overwrite an existing backup.

#### Scenario: Backup while the store runs
- **GIVEN** the store runs
- **WHEN** the owner runs `npm run backup`
- **THEN** a new file such as `backups/kettlebird-2026-12-01-143005.db` exists
- **AND** the command prints its path
- **AND** the store still answers on its address

#### Scenario: Restore from a backup
- **GIVEN** a backup file made by `npm run backup`
- **WHEN** the owner stops the store, copies the backup to the data file path, and starts the store
- **THEN** the catalog shows the products as they were at the time of the backup

### Requirement: Reset to the sample data
The command `npm run reset` SHALL first make a backup, as `npm run backup`
does, and then replace all store data with the data from the seed file. It
SHALL print the path of the backup.

#### Scenario: Reset after changes
- **GIVEN** a data file where the stock of "Sencha" was changed to 0
- **WHEN** the owner runs `npm run reset`
- **THEN** a new backup file exists in `backups/`
- **AND** the catalog shows "Sencha" with the stock from the seed file

### Requirement: Errors do not show internal details
If the store fails while it answers a request, it SHALL answer with status 500
and a short page with no internal details. It SHALL write the details to its
console output.

#### Scenario: Data file not readable during a request
- **GIVEN** the store runs and a request fails inside the store
- **WHEN** a visitor opens the page
- **THEN** the response has status 500 and a short "Something went wrong" page
- **AND** the page shows no file paths, no code and no error text
- **AND** the console output of the store has the error details
