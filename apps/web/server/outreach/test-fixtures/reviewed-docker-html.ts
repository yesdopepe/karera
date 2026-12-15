export const target = "docker-container-tooling";
export const factUrl = "https://docs.docker.com/engine/";
export const companyUrl = "https://www.docker.com/company/";
export const careersUrl = "https://www.docker.com/careers/";
export const factsHtml = `<main><article><h1>Docker Engine</h1>
  <p>Docker Engine is an open source containerization technology for building and containerizing your applications. Docker Engine acts as a client-server application with:</p>
  <ul>
    <li>A server with a long-running daemon process <code>dockerd</code>.</li>
    <li>APIs which specify interfaces that programs can use to talk to and instruct the Docker daemon.</li>
    <li>A command line interface (CLI) client <code>docker</code>.</li>
  </ul>
  <p>The CLI uses <a>Docker APIs</a> to control or interact with the Docker daemon through scripting or direct CLI commands. Many other Docker applications use the underlying API and CLI. The daemon creates and manages Docker objects, such as images, containers, networks, and volumes.</p>
</article></main>`;
export const companyHtml = `<main><h1>Our Company</h1><a href="${careersUrl}">Join our Team</a></main>`;
export const input = (fact = factsHtml, company = companyHtml) => ({
  fact: { url: factUrl, html: fact }, company: { url: companyUrl, html: company },
});
