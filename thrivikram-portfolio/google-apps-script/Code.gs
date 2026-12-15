/**
 * Google Apps Script Web App for Automated Portfolio Sync
 * ------------------------------------------------------
 * Reads: Certificates, Projects, Internships, Hackathons, Volunteering,
 * Resume, CV, Profile (photo + optional Profile.txt), and Skills doc.
 */

const PORTFOLIO_ROOT_FOLDER_ID = "1XVnXcuQrQQmpgBBCSPXxhLVKLpsiUFNS";

function doGet() {
  const root = DriveApp.getFolderById(PORTFOLIO_ROOT_FOLDER_ID);
  const result = {
    syncedAt: new Date().toISOString(),
    certificates: [],
    projects: [],
    internships: [],
    hackathons: [],
    volunteering: [],
    skillsText: "",
    resume: null,
    cv: null,
    profilePhoto: null,
    profileText: "",
  };

  const certsFolder = getSubfolder(root, "Certificates");
  if (certsFolder) result.certificates = listFilesInfo(certsFolder, false);

  const projectsFolder = getSubfolder(root, "Projects");
  if (projectsFolder) result.projects = listFilesInfo(projectsFolder, true);

  const internshipsFolder = getSubfolder(root, "Internships");
  if (internshipsFolder) result.internships = listFilesInfo(internshipsFolder, true);

  const hackathonsFolder =
    getSubfolder(root, "Hackathons") || getSubfolder(root, "Hackathons & Workshops");
  if (hackathonsFolder) result.hackathons = listFilesInfo(hackathonsFolder, true);

  const volunteeringFolder = getSubfolder(root, "Volunteering");
  if (volunteeringFolder) result.volunteering = listFilesInfo(volunteeringFolder, true);

  const resumeFolder = getSubfolder(root, "Resume");
  if (resumeFolder) {
    const files = listFilesInfo(resumeFolder, false, true);
    result.resume = files[0] || null;
  }

  const cvFolder = getSubfolder(root, "CV");
  if (cvFolder) {
    const files = listFilesInfo(cvFolder, false, true);
    result.cv = files[0] || null;
  }

  const profileFolder = getSubfolder(root, "Profile") || getSubfolder(root, "Profile photo");
  if (profileFolder) {
    const files = listFilesInfo(profileFolder, true, false, true);
    for (var i = 0; i < files.length; i++) {
      if (!result.profilePhoto && files[i].imageBase64) result.profilePhoto = files[i];
      if (!result.profileText && files[i].textContent) result.profileText = files[i].textContent;
    }
  }

  const skillsFiles = root.getFilesByName("Skills");
  if (skillsFiles.hasNext()) {
    const f = skillsFiles.next();
    if (f.getMimeType() === MimeType.GOOGLE_DOCS) {
      result.skillsText = DocumentApp.openById(f.getId()).getBody().getText();
    } else {
      result.skillsText = f.getBlob().getDataAsString();
    }
  }

  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function getSubfolder(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : null;
}

function listFilesInfo(folder, includeDocText, includePdfBase64, includeImageBase64) {
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const mime = f.getMimeType();
    const item = {
      id: f.getId(),
      name: f.getName(),
      mimeType: mime,
      description: f.getDescription() || "",
      webViewLink: "https://drive.google.com/file/d/" + f.getId() + "/view",
      createdTime: f.getDateCreated().toISOString(),
      modifiedTime: f.getLastUpdated().toISOString(),
    };

    if (includeDocText) {
      if (mime === MimeType.GOOGLE_DOCS) {
        item.textContent = DocumentApp.openById(f.getId()).getBody().getText();
      } else if (mime.indexOf("text/") === 0) {
        item.textContent = f.getBlob().getDataAsString();
      }
    }

    if (includePdfBase64 && mime === MimeType.PDF) {
      item.pdfBase64 = Utilities.base64Encode(f.getBlob().getBytes());
    }

    if (includeImageBase64 && mime.indexOf("image/") === 0) {
      item.imageBase64 = Utilities.base64Encode(f.getBlob().getBytes());
    }

    files.push(item);
  }

  files.sort(function (a, b) {
    return new Date(b.modifiedTime) - new Date(a.modifiedTime);
  });
  return files;
}
